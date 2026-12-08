import type { DataProvider, ProfileData, ContributionDay } from '../core/types.ts';
export class GitHubError extends Error {
  status: number;
  constructor(message:string,status=502){super(message);this.status=status;}
}
interface RepositoryPage {totalCount:number;nodes:{stargazerCount:number}[];pageInfo:{hasNextPage:boolean;endCursor:string|null}}
interface User {login:string;followers:{totalCount:number};repositories:RepositoryPage;contributionsCollection:{contributionCalendar:{totalContributions:number;weeks:{contributionDays:{date:string;contributionCount:number}[]}[]}}}
const profileQuery = 'query($login:String!){user(login:$login){login followers{totalCount} repositories(first:100,ownerAffiliations:[OWNER],privacy:PUBLIC){totalCount nodes{stargazerCount} pageInfo{hasNextPage endCursor}} contributionsCollection{contributionCalendar{totalContributions weeks{contributionDays{date contributionCount}}}}}}';
const pageQuery = 'query($login:String!,$cursor:String!){user(login:$login){repositories(first:100,after:$cursor,ownerAffiliations:[OWNER],privacy:PUBLIC){totalCount nodes{stargazerCount} pageInfo{hasNextPage endCursor}}}}';
export function githubProvider(token: string, fetcher: typeof fetch = fetch): DataProvider {
  if(!token)throw new GitHubError('GITHUB_TOKEN is not configured',503);
  async function query<T>(query:string,variables:Record<string,string>):Promise<T>{
    const response=await fetcher('https://api.github.com/graphql',{method:'POST',headers:{Authorization:'Bearer '+token,'Content-Type':'application/json','User-Agent':'github-profile-forge'},body:JSON.stringify({query,variables}),signal:AbortSignal.timeout(15000)});
    if(!response.ok)throw new GitHubError('GitHub API unavailable',response.status===429||response.status===403?503:502);
    const json=await response.json() as {data?:T;errors?:unknown[]};
    if(json.errors?.length||!json.data)throw new GitHubError('GitHub GraphQL request failed');
    return json.data;
  }
  return {async profile(username):Promise<ProfileData>{
    const {user}=await query<{user:User|null}>(profileQuery,{login:username});
    if(!user)throw new GitHubError('GitHub user not found',404);
    const cal=user.contributionsCollection.contributionCalendar;
    const days:ContributionDay[]=cal.weeks.flatMap(w=>w.contributionDays.map(d=>({date:d.date,count:d.contributionCount}))).sort((a,b)=>a.date.localeCompare(b.date));
    let page=user.repositories,stars=page.nodes.reduce((n,r)=>n+r.stargazerCount,0);
    for(let i=0;page.pageInfo.hasNextPage;i++){
      if(i>=19||!page.pageInfo.endCursor)throw new GitHubError('Repository pagination limit exceeded',422);
      const next=await query<{user:{repositories:RepositoryPage}}>(pageQuery,{login:username,cursor:page.pageInfo.endCursor});
      page=next.user.repositories;stars+=page.nodes.reduce((n,r)=>n+r.stargazerCount,0);
    }
    return {login:user.login,total:cal.totalContributions,days,followers:user.followers.totalCount,repositories:user.repositories.totalCount,stars};
  }};
}
export function cachedProvider(provider:DataProvider, ttl=900000, max=128):DataProvider{
  const cache=new Map<string,{expires:number;value:Promise<ProfileData>}>();
  return {profile(username){
    const key=username.toLowerCase(),now=Date.now(),hit=cache.get(key);
    if(hit&&hit.expires>now)return hit.value;
    const value=provider.profile(username);
    cache.delete(key);cache.set(key,{expires:now+ttl,value});
    while(cache.size>max)cache.delete(cache.keys().next().value!);
    value.catch(()=>{if(cache.get(key)?.value===value)cache.delete(key);});
    return value;
  }};
}
