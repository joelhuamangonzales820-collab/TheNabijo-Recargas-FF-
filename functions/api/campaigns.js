import {publicCampaigns} from '../_lib/campaigns.js';
export async function onRequestGet({env}){
 try{return Response.json(await publicCampaigns(env.DB),{headers:{'Cache-Control':'no-store'}})}catch{return Response.json({flash:[],coupons:false},{status:503,headers:{'Cache-Control':'no-store'}})}
}