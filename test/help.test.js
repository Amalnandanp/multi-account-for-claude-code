// releaseDate(), updatedLabel() and issueUrl(): the What's new badge and the Report a problem link. Run: npm test
const fs=require('fs'),path=require('path'),os=require('os'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},version:'1.99.0',extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={releaseDate,updatedLabel,issueUrl,HELP_URLS,extVersion,bundledFile};',SRC);
const {releaseDate,updatedLabel,issueUrl,HELP_URLS,extVersion,bundledFile}=m.exports.__t;

const log='# Changelog\n\n## 2.5.0 — 2026-12-08\n\n### New features\n\n## 2.4.1 — 2026-12-06\n';
assert.strictEqual(releaseDate(log,'2.5.0'),'2026-12-08');
assert.strictEqual(releaseDate(log,'2.4.1'),'2026-12-06');
assert.strictEqual(releaseDate(log,'2.4'),'','no partial version match');
assert.strictEqual(releaseDate('', '2.5.0'),'');
const real=fs.readFileSync(path.join(__dirname,'..','CHANGELOG.md'),'utf8');
assert.match(releaseDate(real,extVersion()),/^\d{4}-\d{2}-\d{2}$/,'the packaged version has a dated changelog heading');
assert(bundledFile('changelog.md')&&bundledFile('README.md')&&!bundledFile('nope.md'),'bundled files are found in any letter case');
console.log('PASS release date comes from the version heading in the changelog');

const at=(y,mo,d,h=12)=>new Date(y,mo-1,d,h);
assert.deepStrictEqual(updatedLabel('2026-12-08',at(2026,12,8,0)),{fresh:true,text:'Updated today'});
assert.deepStrictEqual(updatedLabel('2026-12-08',at(2026,12,9,23)),{fresh:true,text:'Updated yesterday'});
assert.deepStrictEqual(updatedLabel('2026-12-08',at(2026,12,12)),{fresh:true,text:'Updated 4 days ago'});
assert.deepStrictEqual(updatedLabel('2026-12-08',at(2026,12,18)),{fresh:true,text:'Updated 10 days ago'});
assert.deepStrictEqual(updatedLabel('2026-12-08',at(2026,12,19)),{fresh:false,text:'Updated 8 Dec 2026'});
assert.deepStrictEqual(updatedLabel('2026-03-28',at(2026,3,30)),{fresh:true,text:'Updated 2 days ago'},'a clock change in between still counts whole days');
assert.deepStrictEqual(updatedLabel('2026-12-08',at(2026,12,7)),{fresh:true,text:'Updated today'},'a clock behind the release reads as today');
assert.strictEqual(updatedLabel('',at(2026,12,8)),null);
console.log('PASS badge: today, yesterday, N days ago for 10 days, then the date');

const url=issueUrl('2.5.0');
assert(url.startsWith(HELP_URLS.issues+'?body='),'opens the repository\'s new-issue page');
const body=decodeURIComponent(url.split('?body=')[1]);
assert(body.includes('Extension: 2.5.0')&&body.includes('Editor: Visual Studio Code 1.99.0')&&body.includes(`System: ${process.platform}`));
for(const secret of [os.homedir(),os.userInfo().username,'.claude','@'])assert(!body.includes(secret),`no personal details (${secret})`);
assert(/^https:\/\/(github\.com|buymeacoffee\.com)\//.test(HELP_URLS.issues)&&/^https:\/\/buymeacoffee\.com\//.test(HELP_URLS.coffee));
console.log('PASS Report a problem fills in versions only, no personal details');
