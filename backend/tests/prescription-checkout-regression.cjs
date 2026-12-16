const fs=require('fs'),vm=require('vm'),assert=require('assert/strict');
(async()=>{let products=[],states=[],filters=[],claimed=null;
class ErrorResponse extends Error{constructor(m,s){super(m);this.statusCode=s}}
const Product={find:()=>({select:()=>({lean:async()=>products})})};
const Prescription={exists:async f=>{filters.push(f);return states.includes(typeof f.status==='string'?f.status:'pending')},findOneAndUpdate:()=>({select:async()=>claimed})};
const c=vm.createContext({process});const m=new vm.SourceTextModule(fs.readFileSync(process.argv[2],'utf8'),{context:c});
await m.link(async id=>{const exports=id==='node:crypto'?require('crypto'):id.includes('localDb')?{getLocalProductModel:()=>Product,getLocalPrescriptionModel:()=>Prescription}:{ErrorResponse};const keys=id==='node:crypto'?['createHash']:Object.keys(exports);const s=new vm.SyntheticModule(keys,function(){for(const k of keys)this.setExport(k,exports[k])},{context:c});return s;});await m.evaluate();const x=m.namespace;
const id='527f1e9702fe74132cebdb2c',user='6af9bb19cde4e849ca1e28c6',items=[{product:id,quantity:1}];
for(const bad of [[],[{product:{$ne:null},quantity:1}],[{product:id,quantity:0}],[{product:id,quantity:1.5}]])assert.throws(()=>x.checkoutQuantities(bad));
products=[{_id:id,name:'Normal',requiresPrescription:false}];assert.equal((await x.restrictedCheckoutItems(items)).length,0);assert.equal(await x.checkoutPrescriptionStatus(user,[]),'not_required');
products=[{_id:id,name:'Restricted',requiresPrescription:true,variants:[]}];const restricted=await x.restrictedCheckoutItems(items);assert.equal(restricted.length,1);
for(const [state,want] of [[[],'required'],[['pending'],'pending'],[['rejected'],'rejected'],[['completed'],'approved']]){states=state;assert.equal(await x.checkoutPrescriptionStatus(user,restricted),want)}
assert.ok(filters.every(f=>f.userId===user&&f.consumedOrder===null&&f.checkoutSignature));
await assert.rejects(x.consumeCheckoutPrescription({},user,restricted,id),e=>e.statusCode===409);assert.equal(await x.consumeCheckoutPrescription({},user,[],id),undefined);
assert.equal(x.prescriptionSignature(restricted),x.prescriptionSignature([...restricted].reverse()));
console.log('PASS: invalid carts, ordinary cart, Rx required/pending/rejected/approved, ownership-scoped queries and unapproved payout guard');
})().catch(e=>{console.error(e);process.exitCode=1});