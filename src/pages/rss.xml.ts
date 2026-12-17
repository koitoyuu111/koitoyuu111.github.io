import rss from '@astrojs/rss'
import {getCollection} from 'astro:content'
import type { APIContext } from 'astro'
export async function GET({site}:APIContext) {
 const posts=await getCollection('posts',({data})=>!data.draft)
 return rss({site:site!,title:'koitoyuu / 嵌入式档案库',description:'嵌入式技术与工程项目复盘',items:posts.sort((a,b)=>b.data.published.valueOf()-a.data.published.valueOf()).map(({slug,data})=>({title:data.title,description:data.description,pubDate:data.published,link:'/posts/'+slug+'/'}))})
}
