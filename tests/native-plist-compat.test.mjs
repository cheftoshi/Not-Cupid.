import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
const require = createRequire(import.meta.url);
const plist = require('plist');

test('Node plist preserves native Buffer/date/array values and default-import compatibility', () => {
  const input = { data: Buffer.from('synthetic'), nested: [{ bytes: Buffer.from([0,255]) }], date: new Date('2026-01-01'), enabled:true, count:42 };
  const parsed = require('tslib').__importDefault(plist).default.parse(plist.build(input));
  assert.deepEqual(parsed,input);
  assert.equal(parsed.data.toString(),'synthetic');
  assert.deepEqual(plist.parse(plist.buildBinary(input)),input);
});

test('patched binary parser rejects a circular reference before output adaptation', () => {
  const trailer=Buffer.alloc(32); trailer[6]=1;trailer[7]=1;
  trailer.writeBigUInt64BE(1n,8);trailer.writeBigUInt64BE(10n,24);
  const input=Buffer.concat([Buffer.from('bplist00'),Buffer.from([0xa1,0,8]),trailer]);
  assert.throws(()=>plist.parse(input),/circular object reference/);
});

test('native-run reads XML and binary synthetic pair records through its real protocol reader', async () => {
  const {PlistProtocolReader}=require('native-run/dist/ios/lib/protocol/protocol.js');
  const {UsbmuxdClient}=require('native-run/dist/ios/lib/client/usbmuxd.js');
  const reader=new PlistProtocolReader(4,()=>{});
  const record={HostID:'synthetic-only',HostCertificate:Buffer.from('not-a-real-certificate')};
  for(const bytes of [Buffer.from(plist.build(record)),Buffer.from(plist.buildBinary(record))]) {
    const response=reader.parseBody(Buffer.from(plist.build({PairRecordData:bytes})));
    assert(Buffer.isBuffer(response.PairRecordData));
    const result=await UsbmuxdClient.prototype.readPairRecord.call({protocolClient:{sendMessage:async()=>response}},'synthetic');
    assert.deepEqual(result,record);
  }
});

test('Capacitor Cordova manual-step path parses a synthetic Info.plist', async () => {
  const dir=await mkdtemp(join(tmpdir(),'nc-plist-'));
  const {logger}=require('@capacitor/cli/dist/log.js');
  const old=logger.warn;const warnings=[];logger.warn=(message)=>warnings.push(message);
  try {
    await writeFile(join(dir,'Info.plist'),plist.build({CFBundleName:'Synthetic',Allowed:['old']}));
    const plugin={id:'synthetic-plugin',xml:{platform:[{$:{name:'ios'},'config-file':[{$:{target:'Info.plist',parent:'Allowed'},array:[{string:['new']}]}]}]}};
    await require('@capacitor/cli/dist/cordova.js').logCordovaManualSteps([plugin],{ios:{name:'ios',nativeTargetDirAbs:dir},app:{extConfig:{}}},'ios');
    for(let i=0;i<100&&!warnings.length;i++)await new Promise(r=>setTimeout(r,10));
    assert(warnings.some(x=>x.includes('new')),'real Cordova parse path should produce missing-entry guidance');
  } finally {logger.warn=old;await rm(dir,{recursive:true,force:true});}
});

test('updated glob/minimatch retain rimraf glob cleanup in an isolated directory', async()=>{
  const dir=await mkdtemp(join(tmpdir(),'nc-glob-'));
  try {
    await writeFile(join(dir,'remove.tmp'),'synthetic');await writeFile(join(dir,'keep.txt'),'synthetic');
    await require('rimraf').rimraf(join(dir,'*.tmp'),{glob:true});
    assert.deepEqual(await require('glob').glob('*',{cwd:dir}),['keep.txt']);
    assert(require('semver').satisfies(process.version,'>=24'));
  }finally{await rm(dir,{recursive:true,force:true});}
});

test('compatibility installer is idempotent and refuses unexpected upstream entry content', async()=>{
  const {execFileSync,spawnSync}=require('node:child_process');
  const {mkdir,copyFile}=await import('node:fs/promises');
  execFileSync(process.execPath,['scripts/install-native-plist-compat.mjs']);
  const dir=await mkdtemp(join(tmpdir(),'nc-plist-installer-'));
  try{
    await mkdir(join(dir,'scripts'));
    await mkdir(join(dir,'node_modules/plist/dist'),{recursive:true});
    await copyFile('scripts/install-native-plist-compat.mjs',join(dir,'scripts/install.mjs'));
    await writeFile(join(dir,'node_modules/plist/package.json'),JSON.stringify({name:'plist',version:'5.0.1',main:'dist/index.js'}));
    await writeFile(join(dir,'node_modules/plist/dist/index.js'),'unexpected upstream content');
    const result=spawnSync(process.execPath,[join(dir,'scripts/install.mjs')],{encoding:'utf8'});
    assert.equal(result.status,1);assert.match(result.stderr,/Unexpected plist entry/);
  }finally{await rm(dir,{recursive:true,force:true});}
});
