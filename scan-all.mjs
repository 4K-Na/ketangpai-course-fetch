// scan-all.mjs — 平台结构自检：全课程 × 全栏目扫描，输出 scan-result.json
// 用于平台改版后对比栏目分布与字段形态变化。
// 基础地址与 token 解析复用 lib/api.mjs（支持 KT_API_BASE / KT_TOKEN）。
import fs from 'node:fs';
import { BASE as B, findToken } from './lib/api.mjs';
const TK = findToken(process.cwd());
const H = { token: TK, 'Content-Type': 'application/json' };
let courses = [];
for(const u of [`${B}/TestpaperApi/importlist?courserole=0&token=${TK}`,`${B}/CourseApi/semesterCourseList?courserole=0&token=${TK}`,`${B}/LetterApi/getCourseList?courserole=0&token=${TK}`]){
  try{ const r=await fetch(u,{headers:{token:TK}}); const j=await r.json(); const d=j?.data;
    const arr=d?.lists||(Array.isArray(d)?d:d?.list)||[];
    for(const c of arr){ const id=c.id||c.courseid; const name=c.coursename||c.name||c.title; if(id&&name) courses.push({id,name,cls:c.classname||c.class||''}); }
  }catch(e){}
}
courses=[...new Map(courses.map(c=>[c.id,c])).values()];
const get=async(cid,ct)=>{
  const body={courseid:cid,contenttype:ct,dirid:0,lessonlink:[],sort:[],page:1,limit:200,desc:3,courserole:0,vtr_type:"",reqtimestamp:Date.now()};
  const r=await fetch(`${B}/FutureV2/CourseMeans/getCourseContent?token=${TK}`,{method:'POST',headers:H,body:JSON.stringify(body)});
  try{ return (await r.json())?.data||{}; }catch{ return {}; }
};
const normAtt=(v)=>{
  if(!v) return [];
  if(Array.isArray(v)) return v;
  if(typeof v==='object') return v.url||v.name ? [v] : Object.values(v).filter(x=>x&&typeof x==='object');
  return [];
};
const CT=[0,1,2,3,4,5,6,7,8,9,10,11,12];
const labelByCt={}, ctStats={}, itemSamples={}, attExt={}, fieldKeys={}, shapeStats={att:{},task:{},dirid:{}};
const shape=v=>Array.isArray(v)?'array':(v===null||v===undefined?'null':typeof v);
let done=0;
async function worker(queue){
  while(queue.length){
    const {cid,cname,ct}=queue.shift();
    const d=await get(cid,ct);
    const L=d.list||[];
    ctStats[ct]=ctStats[ct]||{items:0,courses:0};
    if(L.length) ctStats[ct].courses++;
    ctStats[ct].items+=L.length;
    for(const x of L){
      const lb=x.activitylabel||'(空)';
      (labelByCt[ct]=labelByCt[ct]||{})[lb]=(labelByCt[ct][lb]||0)+1;
      fieldKeys[ct]=fieldKeys[ct]||new Set(); Object.keys(x).forEach(k=>fieldKeys[ct].add(k));
      shapeStats.att[shape(x.attachment)]=(shapeStats.att[shape(x.attachment)]||0)+1;
      shapeStats.task[shape(x.task)]=(shapeStats.task[shape(x.task)]||0)+1;
      shapeStats.dirid[shape(x.dirid)]=(shapeStats.dirid[shape(x.dirid)]||0)+1;
      for(const a of normAtt(x.attachment)){ const e=(a.ext_type||'?').toLowerCase(); attExt[e]=(attExt[e]||0)+1; }
      const key=ct+'|'+lb;
      if(!itemSamples[key]) itemSamples[key]={course:cname,cid,title:x.title,contenttype:x.contenttype,type:x.type,activitylabel:lb,attShape:shape(x.attachment),taskShape:shape(x.task),diridShape:shape(x.dirid),keys:Object.keys(x),taskKeys:x.task&&typeof x.task==='object'?Object.keys(x.task):[]};
    }
    if(++done%200===0) console.log('...',done);
  }
}
const q=[]; for(const c of courses) for(const ct of CT) q.push({cid:c.id,cname:c.name,ct});
await Promise.all(Array.from({length:8},()=>worker(q)));
fs.writeFileSync('scan-result.json',JSON.stringify({courseCount:courses.length,ctStats,labelByCt,attExt,itemSamples,shapeStats,fields:Object.fromEntries(Object.entries(fieldKeys).map(([k,v])=>[k,[...v]]))},null,2),'utf8');
console.log('\n=== contenttype 实测含义 ===');
for(const ct of CT){ const s=ctStats[ct]||{items:0,courses:0}; if(!s.items) continue;
  console.log(`ct=${String(ct).padStart(2)} | 条目${String(s.items).padStart(4)} | 课程${String(s.courses).padStart(3)} | ${Object.entries(labelByCt[ct]||{}).map(([k,v])=>k+':'+v).join('  ')}`); }
console.log('\n=== 字段形态（关键坑）===');
for(const [k,v] of Object.entries(shapeStats)) console.log(`  ${k}: ${Object.entries(v).map(([a,b])=>a+':'+b).join('  ')}`);
console.log('\n=== 附件扩展名 ===');
console.log('  '+Object.entries(attExt).sort((a,b)=>b[1]-a[1]).map(([k,v])=>`${k}:${v}`).join('  '));
