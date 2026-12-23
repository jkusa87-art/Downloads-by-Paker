const A=require('../desktop/kojarzenie.js'),as=require('assert');
function R(db){return async a=>{const k=a[1],n=a.includes('/v')?'@'+a[a.indexOf('/v')+1]:'';if(a[0]=='add'){db[k]=a[a.indexOf('/d')+1];return 'ok';}
 let v=db[k+n];if(v===undefined&&k.startsWith('HKCR\\'))v=db[k.replace('HKCR\\','HKCU\\Software\\Classes\\')]??db[k.replace('HKCR\\','HKLM\\Software\\Classes\\')];return v===undefined?null:`\r\n${k}\r\n    (Domyślna)    REG_SZ    ${v}\r\n\r\n`;}}
(async()=>{const exe='C:\\P F\\Downloads by Paker.exe',C='HKCU\\Software\\Classes\\';let db={};let a=A({exe,platform:'win32',run:R(db)});as(await a.start(false));as.equal(await a.set(false),false);as.equal(await a.start(true),false);as(await a.set(true));
db={[C+'.torrent']:'qb',[C+'qb\\shell\\open\\command']:'"q.exe" "%1"'};a=A({exe,platform:'win32',run:R(db)});as.equal(await a.start(),false);as(await a.set(true));
let o=0;db={['HKCU\\Software\\Microsoft\\Windows\\CurrentVersion\\Explorer\\FileExts\\.torrent\\UserChoice@ProgId']:'qb'};a=A({exe,platform:'win32',run:R(db),openSettings:()=>o++});as.equal(await a.set(true),false);as.equal(o,1);console.log('OK')})()
