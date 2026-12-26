import {readFileSync,writeFileSync,readdirSync} from 'node:fs';
import {createHash} from 'node:crypto';
const files = readdirSync('dist',{recursive:true})
  .filter(name=>name==='index.html'||name==='manifest.webmanifest'||name.startsWith('assets/')&&!name.endsWith('.map')).sort();
if(!files.some(name=>name.endsWith('.js'))||!files.includes('index.html'))throw Error('Missing application assets');
const hash=createHash('sha256');
for(const name of files)hash.update(name).update(readFileSync('dist/'+name));
const digest=hash.digest('hex');
writeFileSync('dist/sw.js',readFileSync('public/sw.js','utf8').replace('__RELEASE__',digest).replace('/* PRECACHE */ []',JSON.stringify(files)));
writeFileSync('dist/release.json',JSON.stringify({commit:process.env.GITHUB_SHA??'local',digest,files}));
