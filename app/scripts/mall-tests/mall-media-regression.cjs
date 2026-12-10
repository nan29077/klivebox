// 운영 DB 없이 실제 예시 피드·미디어 자산·배너 연결을 검증한다.
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const ts = require('typescript');
const root = path.resolve(__dirname, '../..');
const cache = new Map();
let checks = 0;
function check(value, message) { assert.ok(value, message); checks++; }
function load(file) {
  if (!path.extname(file)) file += '.ts';
  if (cache.has(file)) return cache.get(file);
  if (file.endsWith('.json')) return JSON.parse(fs.readFileSync(file, 'utf8'));
  const module = { exports: {} }; cache.set(file, module.exports);
  const code = ts.transpileModule(fs.readFileSync(file, 'utf8'), {compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020,esModuleInterop:true}}).outputText;
  vm.runInNewContext(code, {module, exports:module.exports, process:{env:{NODE_ENV:'development'}}, Date, require(id) {
    if (id.startsWith('@/')) return load(path.join(root,'src',id.slice(2)));
    if (id.startsWith('.')) return load(path.resolve(path.dirname(file),id));
    throw new Error('DB·외부 의존성은 이 검증에서 사용할 수 없습니다: '+id);
  }}, {filename:file});
  cache.set(file,module.exports); return module.exports;
}
const media = load(path.join(root,'src/lib/mall/demo-media.json'));
const lives = load(path.join(root,'src/lib/mall/live-demo.ts')).demoLives();
const shorts = load(path.join(root,'src/lib/shortform/demo.ts')).demoShortForms();
check(lives.length === 5 && shorts.length === 5, '라이브·숏폼 각각 5개');
check(new Set([...media.lives,...media.shorts].map(m=>m.sourceId)).size===10, '촬영 원본 10개 중복 없음');
check(new Set([...lives.map(v=>v.playbackUrl),...shorts.map(v=>v.videoUrl)]).size===10, '피드의 재생 주소 중복 없음');
const hashes = new Set();
for (const [index, entry] of [...lives.map(v=>({url:v.playbackUrl,cover:v.thumbnail,title:v.title})),...shorts.map(v=>({url:v.videoUrl,cover:v.coverUrl,title:v.title}))].entries()) {
  const data = fs.readFileSync(path.join(root,'public',entry.url));
  const jpg = fs.readFileSync(path.join(root,'public',entry.cover));
  check(data.toString('ascii',4,8)==='ftyp',entry.url+' MP4 시그니처');
  check(data.length>100000 && data.length<3000000,entry.url+' 모바일 전송 크기');
  const moov=data.indexOf(Buffer.from('moov')), mdat=data.indexOf(Buffer.from('mdat'));
  check(moov>0 && moov<mdat,entry.url+' faststart');
  check(data.includes(Buffer.from('avc1')),entry.url+' H.264');
  check(jpg[0]===0xff && jpg[1]===0xd8 && jpg.length>5000,entry.cover+' JPEG 표지');
  check(entry.title===([...media.lives,...media.shorts][index]).title,entry.url+' 장면에 맞춘 제목');
  hashes.add(crypto.createHash('sha256').update(data).digest('hex'));
}
check(hashes.size===10,'실제 영상 바이트 10개 중복 없음');
check(shorts.every((s,i)=>s.demo===true && s.durationSec===media.shorts[i].durationSec),'숏폼 예시 표시와 재생시간');
const {DEMO_BANNERS:banners} = load(path.join(root,'src/lib/mall/demo.ts'));
for (const b of banners) {
 check(fs.existsSync(path.join(root,'public',b.imageUrl)),b.id+' PC 배너');
 check(fs.existsSync(path.join(root,'public',b.mobileImageUrl)),b.id+' 모바일 배너');
}
if (banners[0].imageUrl.includes('/banners/buybricks-')) {
 check(new Set(banners.map(b=>b.imageUrl)).size===3,'K 브랜드몰 세 배너 구분');
} else {
 check(banners.every(b=>b.imageUrl==='/mall/hero-members.webp'),'K 브랜드몰 기존 배너 유지');
}
console.log('영상·배너 회귀 검증 '+checks+'개 통과');

