import {test} from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import {readFileSync} from 'node:fs';
const app=readFileSync(new URL('../app.js',import.meta.url),'utf8');
const helper=app.match(/function validateIterations\(value\) \{[\s\S]*?\n\}/)[0];
const parse=app.match(/function parseCarrierBytes\(bytes\) \{[\s\S]*?\n\}/)[0];
const ctx={MAX_KDF_ITERATIONS:1000000,MAX_MESSAGE_BYTES:6000,TAG_BYTES:16,CARRIER_MAGIC:[90,82,87,49],CARRIER_VERSION_V1:1,CARRIER_VERSION_V2:2,readUint32:(b,i)=>new DataView(b.buffer,b.byteOffset,b.byteLength).getUint32(i),crc32:()=>0};
vm.createContext(ctx);vm.runInContext(helper+'\n'+parse,ctx);
function packet(n,len=48,version=2){const b=new Uint8Array(34+len);b.set(ctx.CARRIER_MAGIC);b[4]=version;const v=new DataView(b.buffer);v.setUint32(6,n);v.setUint32(26,len);return b}
test('valid historical and current work factors remain accepted',()=>{
 for(const n of [0,250000,320000,450000,1000000])assert.equal(ctx.parseCarrierBytes(packet(n)).iterations,n);
 assert.equal(ctx.parseCarrierBytes(packet(320000,48,1)).version,1);
});
test('excessive KDF work is rejected before derivation',()=>{
 for(const n of [1000001,4294967295])assert.throws(()=>ctx.parseCarrierBytes(packet(n)),/反復回数/);
 for(const n of [-1,1.5,NaN,Infinity])assert.throws(()=>ctx.validateIterations(n),/反復回数/);
 assert.match(app,/iterations=validateIterations\(iterations\)/);
 new vm.Script(app);
});
test('carrier payload limit matches existing 6000-byte message capacity',()=>{assert.equal(ctx.parseCarrierBytes(packet(320000,6032)).data.length,6032);assert.throws(()=>ctx.parseCarrierBytes(packet(320000,6033)),/上限/);});
