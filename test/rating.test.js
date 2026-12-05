// ratingDue() and reviewUrl(): when the rating card shows, and which store page Rate it opens. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={ratingDue,reviewUrl,RATING};',SRC);
const {ratingDue,reviewUrl,RATING}=m.exports.__t;
const DAY=864e5,now=Date.UTC(2026,11,20),seen=now-8*DAY;
assert(!ratingDue({},now)&&!ratingDue(undefined,now));
assert(!ratingDue({firstSeen:seen,switches:RATING.minSwitches-1},now),'too few switches');
assert(!ratingDue({firstSeen:now-6*DAY,switches:5},now),'too soon after install');
assert(ratingDue({firstSeen:seen,switches:RATING.minSwitches},now));
console.log('PASS shows only after 7 days and 3 switches');
assert(!ratingDue({firstSeen:seen,switches:5,nextAt:now+DAY},now)&&ratingDue({firstSeen:seen,switches:5,nextAt:now-1},now));
assert(!ratingDue({firstSeen:seen,switches:5,done:true},now));
console.log('PASS Later waits until its date; Rate it and Don\'t ask again end it');
assert(reviewUrl('Visual Studio Code').startsWith('https://marketplace.visualstudio.com/')&&reviewUrl('Visual Studio Code - Insiders').includes('marketplace'));
for(const app of ['Cursor','Windsurf','VSCodium','Antigravity'])assert(reviewUrl(app).startsWith('https://open-vsx.org/'),app);
console.log('PASS VS Code opens the Marketplace review page; other editors open Open VSX');
