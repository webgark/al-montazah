// Faux client Supabase (données fictives) pour tester l'interface
const W = [{id:1,name:"Hicham",is_active:true},{id:2,name:"Mohammed",is_active:true},{id:3,name:"Nassim",is_active:true},{id:4,name:"Boujemaa",is_active:true}];
const cats = [["Construction","Ciment"],["Construction","Sable"],["Construction","Tâcheron"],["Électricité","Fournitures électriques"],["Eau","Fournitures plomberie"],["Zellige","Zellige"],["Factures & administratif","Factures"],["Gardien de nuit","Gardien de nuit"],["Fer (ferraillage)","Fer (ferraillage)"]];
let seed = 7; const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const tx = []; let id = 1;
const now = Date.now();
for (let i = 0; i < 70; i++) {
  const d = new Date(now - Math.floor(rnd() * 75) * 864e5 - rnd() * 8e7).toISOString();
  const c = cats[Math.floor(rnd() * cats.length)];
  tx.push({id:id++,wallet_id:1+Math.floor(rnd()*4),kind:"depense",amount:Math.round(rnd()*3000+20),to_wallet_id:null,main_category:c[0],category:c[1],notes:i%3?"Note de test "+i:"ملاحظة بالعربية",occurred_at:d,created_by:"u1"});
}
tx.push({id:id++,wallet_id:1,kind:"entree",amount:30000,to_wallet_id:null,main_category:"Ajout de solde",category:"Ajout de solde",notes:null,occurred_at:new Date(now-3*864e5).toISOString(),created_by:"u1"});
tx.push({id:id++,wallet_id:1,kind:"transfert",amount:5000,to_wallet_id:2,main_category:null,category:null,notes:"Meknès",occurred_at:new Date(now-2*864e5).toISOString(),created_by:"u1"});
tx.push({id:id++,wallet_id:2,kind:"depense",amount:450,to_wallet_id:null,main_category:"Construction",category:"Sable",notes:"Aujourd'hui",occurred_at:new Date(now-3600e3).toISOString(),created_by:"u1"});
const bal = () => W.map(w => { let b=0,e=0,dp=0; tx.forEach(t=>{const a=+t.amount; if(t.wallet_id===w.id){ if(t.kind==="entree"){b+=a;e+=a}else{b-=a; if(t.kind!=="transfert")dp+=a}} if(t.to_wallet_id===w.id&&t.kind==="transfert")b+=a;}); return {...w,balance:b,total_entrees:e,total_depenses:dp}; });
const T = {
  wallets: W, transactions: tx,
  categories: cats.map((c,i)=>({id:i+1,main:c[0],name:c[1]})),
  members: [{user_id:"u1",email:"admin@test.local",display_name:"Admin Test",role:"admin",wallet_id:1,created_at:"2026-01-01"},{user_id:"u2",email:"mohammed@test.local",display_name:"Mohammed",role:"membre",wallet_id:2,created_at:"2026-01-02"}],
  transaction_photos: [{id:1,transaction_id:tx[tx.length-1].id,path:`${tx[tx.length-1].id}/a.jpg`}],
};
class Q {
  constructor(t){this.t=t;this.f=[];this.op="select";this.one=false;}
  select(){return this} order(){return this} range(){return this}
  eq(k,v){this.f.push(r=>r[k]===v);return this}
  maybeSingle(){this.one=true;return this} single(){this.one=true;return this}
  insert(r){this.op="insert";this.row=r;return this}
  update(r){this.op="update";this.row=r;return this}
  delete(){this.op="delete";return this}
  then(res){
    const rows = this.t==="wallet_balances"?bal():T[this.t];
    if(this.op==="insert"){const n={id:Math.max(0,...rows.map(r=>r.id||0))+1,created_by:"u1",...this.row};rows.unshift(n);return res({data:this.one?n:[n],error:null});}
    let out=rows.filter(r=>this.f.every(f=>f(r)));
    if(this.op==="update"){out.forEach(r=>Object.assign(r,this.row));return res({data:out,error:null});}
    if(this.op==="delete"){out.forEach(r=>rows.splice(rows.indexOf(r),1));return res({data:null,error:null});}
    if(this.t==="transactions")out=[...out].sort((a,b)=>b.occurred_at.localeCompare(a.occurred_at));
    return res({data:this.one?(out[0]??null):out,error:null});
  }
}
const img = "data:image/svg+xml," + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" width="300" height="400"><rect width="300" height="400" fill="#f5e6c8"/><text x="30" y="60" font-size="28">Reçu test</text></svg>');
export function createClient(){
  return {
    auth:{getSession:async()=>({data:{session:{user:{id:"u1",user_metadata:{}}}}}),onAuthStateChange(){},signOut:async()=>({}),updateUser:async()=>({error:null})},
    from:(t)=>new Q(t),
    rpc:async()=>({data:true,error:null}),
    storage:{from:()=>({createSignedUrls:async(p)=>({data:p.map(x=>({path:x,signedUrl:img})),error:null}),upload:async()=>({error:null}),remove:async()=>({error:null})})},
    functions:{invoke:async()=>({data:{ok:true},error:null})},
  };
}
