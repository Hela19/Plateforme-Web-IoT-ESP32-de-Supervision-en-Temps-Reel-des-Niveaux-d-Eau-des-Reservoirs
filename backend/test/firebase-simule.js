// Base Firestore simulee en memoire, utilisee seulement par les tests.
const D=()=>+(process.env.LENT||0); const data={}; let n=0;
const w=v=>new Promise(r=>setTimeout(()=>r(v),D()));
const col=c=>{data[c]=data[c]||new Map();const m=data[c];const snap=a=>({forEach:f=>a.forEach(([id,d])=>f({id,data:()=>d}))});
 return {get:()=>w().then(()=>snap([...m])),where:(k,o,v)=>({get:()=>w().then(()=>snap([...m].filter(x=>x[1][k]===v)))}),orderBy:()=>({limit:()=>({get:()=>w().then(()=>snap([...m]))})}),
 add:d=>w().then(()=>{const id='d'+n++;m.set(id,d);return{id}}),doc:id=>({get:()=>w().then(()=>({exists:m.has(id),id,data:()=>m.get(id)})),set:d=>w().then(()=>{m.set(id,{...(m.get(id)||{}),...d})}),update:d=>w().then(()=>{m.set(id,{...m.get(id),...d})})})}};
module.exports={db:{collection:col,_store:data},admin:{auth:()=>({verifyIdToken:async()=>({uid:'u'})})}};
