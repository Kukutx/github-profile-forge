import type { DataProvider,ProfileData,CalendarData,OverviewData,ContributionDay,LanguageCount } from '../core/types.ts';
export class GitHubError extends Error {
  readonly status:number;
  readonly retryAfter?:number;
  constructor(message:string,status=502,retryAfter?:number){super(message);this.status=status;this.retryAfter=retryAfter;}
}
interface Repo {stargazerCount:number;isFork:boolean;primaryLanguage:{name:string;color:string|null}|null}
interface RepositoryPage {totalCount:number;nodes:(Repo|null)[];pageInfo:{hasNextPage:boolean;endCursor:string|null}}
interface CalendarUser {login:string;contributionsCollection:{contributionCalendar:{totalContributions:number;weeks:{contributionDays:{date:string;contributionCount:number;contributionLevel?:string}[]}[]}}}
const repositoryFields='totalCount nodes{stargazerCount isFork primaryLanguage{name color}} pageInfo{hasNextPage endCursor}';
const calendarQuery='query($login:String!,$from:DateTime,$to:DateTime){user(login:$login){login contributionsCollection(from:$from,to:$to){contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}}}';
const rollingCalendarQuery='query($login:String!){user(login:$login){login contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount contributionLevel}}}}}}';
const overviewQuery='query($login:String!){user(login:$login){login followers{totalCount} repositories(first:100,ownerAffiliations:[OWNER],privacy:PUBLIC){'+repositoryFields+'}}}';
const pageQuery='query($login:String!,$cursor:String!){user(login:$login){repositories(first:100,after:$cursor,ownerAffiliations:[OWNER],privacy:PUBLIC){'+repositoryFields+'}}}';
const levels:Record<string,0|1|2|3|4>={NONE:0,FIRST_QUARTILE:1,SECOND_QUARTILE:2,THIRD_QUARTILE:3,FOURTH_QUARTILE:4};
function validCount(n:unknown):n is number{return Number.isSafeInteger(n)&&Number(n)>=0;}
function count(n:unknown):number{if(!validCount(n))throw new GitHubError('Invalid numeric GitHub response');return n;}
function validDay(s:string):boolean{
  return /^\d{4}-\d{2}-\d{2}$/.test(s)&&Number.isFinite(Date.parse(s+'T00:00:00Z'))&&new Date(s+'T00:00:00Z').toISOString().slice(0,10)===s;
}
export function normalizeCalendar(user:CalendarUser,year?:number):CalendarData{
  const c=user.contributionsCollection.contributionCalendar,days:ContributionDay[]=[],seen=new Set<string>();
  for(const week of c.weeks)for(const d of week.contributionDays){
    if(!validDay(d.date)||seen.has(d.date))throw new GitHubError('Invalid or duplicate contribution date');
    seen.add(d.date);
    const n=count(d.contributionCount);
    const level=d.contributionLevel===undefined?undefined:levels[d.contributionLevel];
    if(d.contributionLevel!==undefined&&level===undefined)throw new GitHubError('Invalid contribution level');
    days.push({date:d.date,count:n,level});
  }
  days.sort((a,b)=>a.date.localeCompare(b.date));
  if(days.length>367)throw new GitHubError('Contribution calendar exceeds annual range');
  if(days.length>1&&(Date.parse(days.at(-1)!.date)-Date.parse(days[0].date))/86400000>=367)throw new GitHubError('Contribution calendar exceeds annual range');
  const total=count(c.totalContributions);
  if(days.reduce((n,d)=>n+d.count,0)!==total)throw new GitHubError('Contribution total does not match daily counts');
  return {login:user.login,total,days,year};
}
export function githubProvider(token: string, fetcher: typeof fetch = fetch): DataProvider {
  if(!token)throw new GitHubError('GITHUB_TOKEN is not configured',503);
  async function query<T>(query:string,variables:Record<string,string|null>):Promise<T>{
    let response:Response;
    try{response=await fetcher('https://api.github.com/graphql',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','User-Agent':'github-profile-forge'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(15000)});}
    catch{throw new GitHubError('GitHub API request failed or timed out',503,60);}
    if(!response.ok){
      const limited=response.status===429||response.status===403;
      const retry=Number(response.headers.get('retry-after'));
      throw new GitHubError('GitHub API unavailable',limited?503:502,limited?(Number.isFinite(retry)&&retry>0?Math.min(3600,retry):60):undefined);
    }
    if((response.headers.get('x-oauth-scopes')??'').split(',').some(scope=>scope.trim()==='repo'))throw new GitHubError('Use a token without private repository access',503);
    const json=await response.json() as {data?:T;errors?:{type?:string}[]};
    if(json.errors?.length){
      if(json.errors.every(e=>e.type==='NOT_FOUND'))throw new GitHubError('GitHub user not found',404);
      if(json.errors.some(e=>e.type==='RATE_LIMITED'))throw new GitHubError('GitHub API rate limited',503,60);
      throw new GitHubError('GitHub GraphQL request failed');
    }
    if(!json.data)throw new GitHubError('Invalid GitHub response');
    return json.data;
  }
  const calendar=async(username:string,year?:number):Promise<CalendarData>=>{
    const now=new Date();
    if(year!==undefined&&(!Number.isInteger(year)||year<2008||year>now.getUTCFullYear()))throw new GitHubError('Year must be between 2008 and the current year',400);
    const from=year===undefined?null:new Date(Date.UTC(year,0,1)).toISOString();
    const to=year===undefined?null:new Date(Math.min(now.getTime(),Date.UTC(year,11,31,23,59,59))).toISOString();
    const {user}=await query<{user:CalendarUser|null}>(year===undefined?rollingCalendarQuery:calendarQuery,year===undefined?{login:username}:{login:username,from,to});
    if(!user)throw new GitHubError('GitHub user not found',404);
    return normalizeCalendar(user,year);
  };
  const overview=async(username:string):Promise<OverviewData>=>{
    const {user}=await query<{user:{login:string;followers:{totalCount:number};repositories:RepositoryPage}|null}>(overviewQuery,{login:username});
    if(!user)throw new GitHubError('GitHub user not found',404);
    let page=user.repositories,stars=0,seenRepositories=0;
    const languageCounts=new Map<string,LanguageCount>(),cursors=new Set<string>();
    for(let i=0;;i++){
      for(const r of page.nodes){
        if(!r)throw new GitHubError('Incomplete public repository data');
        seenRepositories++;
        stars+=count(r.stargazerCount);
        if(r.isFork||!r.primaryLanguage)continue;
        const {name,color}=r.primaryLanguage;
        const entry=languageCounts.get(name)??{name,repositories:0,color:color&&/^#[0-9a-f]{6}$/i.test(color)?color:undefined};
        entry.repositories++;languageCounts.set(name,entry);
      }
      if(!page.pageInfo.hasNextPage)break;
      const cursor=page.pageInfo.endCursor;
      if(i>=19||!cursor||cursors.has(cursor))throw new GitHubError('Repository pagination limit exceeded or repeated cursor',422);
      cursors.add(cursor);
      const next=await query<{user:{repositories:RepositoryPage}|null}>(pageQuery,{login:username,cursor});
      if(!next.user)throw new GitHubError('GitHub user not found',404);
      page=next.user.repositories;
    }
    if(seenRepositories!==count(user.repositories.totalCount))throw new GitHubError('Public repository data changed during pagination; retry later',503,60);
    return {login:user.login,followers:count(user.followers.totalCount),repositories:count(user.repositories.totalCount),stars,languages:[...languageCounts.values()].sort((a,b)=>b.repositories-a.repositories||a.name.localeCompare(b.name))};
  };
  return {calendar,overview,async profile(username){const [a,b]=await Promise.all([calendar(username),overview(username)]);return {...b,...a};}};
}
export function memoize<T>(load:(key:string)=>Promise<T>,ttl=900000,max=128):(key:string)=>Promise<T>{
  if(!Number.isFinite(ttl)||ttl<=0||!Number.isSafeInteger(max)||max<1)throw new Error('Invalid cache configuration');
  const cache=new Map<string,{expires:number;value:Promise<T>}>();
  return key=>{
    const now=Date.now(),hit=cache.get(key);
    if(hit&&hit.expires>now){cache.delete(key);cache.set(key,hit);return hit.value;}
    const value=Promise.resolve().then(()=>load(key));
    cache.delete(key);const entry={expires:now+ttl,value};cache.set(key,entry);
    while(cache.size>max)cache.delete(cache.keys().next().value!);
    value.then(()=>{if(cache.get(key)===entry)entry.expires=Date.now()+ttl;},()=>{if(cache.get(key)===entry)cache.delete(key);});
    return value;
  };
}
export function cachedProvider(provider:DataProvider,ttl=900000,max=128):DataProvider{
  const profiles=memoize(key=>provider.profile(key),ttl,max);
  const calendars=provider.calendar?memoize(key=>{const [login,year]=key.split(':');return provider.calendar!(login,year==='rolling'?undefined:Number(year));},ttl,max):undefined;
  const overviews=provider.overview?memoize(key=>provider.overview!(key),ttl,max):undefined;
  const calendar=calendars?(username:string,year?:number)=>calendars(username.toLowerCase()+':'+(year??'rolling')):undefined;
  const overview=overviews?(username:string)=>overviews(username.toLowerCase()):undefined;
  return {calendar,overview,profile:calendar&&overview?async(username):Promise<ProfileData>=>{const [a,b]=await Promise.all([calendar(username),overview(username)]);return {...b,...a};}:username=>profiles(username.toLowerCase())};
}
