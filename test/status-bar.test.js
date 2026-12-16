// statusUsage(), resetShort(): the status bar names its limit and says which day it resets. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={statusUsage,resetShort,topLimit};',SRC);
const {statusUsage,resetShort,topLimit}=m.exports.__t;

// A fixed "now": Wednesday 16 Dec 2026, 10:00 local time.
const now=new Date(2026,11,16,10,0).getTime();
const at=(d,h,mi=0)=>new Date(2026,11,16+d,h,mi).toISOString();
assert.strictEqual(resetShort(at(0,17,30),now),'5:30 pm','today: time only');
assert.strictEqual(resetShort(at(1,9,5),now),'tomorrow 9:05 am','tomorrow');
assert.strictEqual(resetShort(at(4,17,30),now),'Sun 5:30 pm','within the week: weekday');
assert.strictEqual(resetShort(at(6,0,0),now),'Tue 12:00 am','six days on: still the weekday');
assert.strictEqual(resetShort(at(7,9,0),now),'23 Dec','a week or more: the date');
assert.strictEqual(resetShort('',now),'','no reset time');
assert.strictEqual(resetShort(at(0,10,15),now),'in 15 min','under 2 hours: a countdown');
assert.strictEqual(resetShort(at(0,11,40),now),'in 1 hr 40 min');
assert.strictEqual(resetShort(at(0,11,0),now),'in 1 hr','whole hours drop the minutes');
assert.strictEqual(resetShort(new Date(now+30e3).toISOString(),now),'in 1 min','never 0 min');
assert.strictEqual(resetShort(at(0,12,0),now),'12:00 pm','2 hours or more: the time');
console.log('PASS reset time counts down under 2 hours, then says today, tomorrow, the weekday or the date');

const L=(kind,percent,resetsAt='',label='')=>({kind,percent,resetsAt,label});
assert.strictEqual(statusUsage(L('five_hour',42.4),now),'5h 42%');
assert.strictEqual(statusUsage(L('seven_day',87,'','Current week (all models)'),now),'week 87%');
assert.strictEqual(statusUsage(L('seven_day_opus',91,'','Current week (Opus)'),now),'Opus week 91%');
assert.strictEqual(statusUsage(L('seven_day',100,at(4,17,30),'Current week (all models)'),now),'week limit · resets Sun 5:30 pm');
assert.strictEqual(statusUsage(L('five_hour',99.6,at(0,10,25)),now),'5h limit · resets in 25 min','99.5% or more counts as reached');
assert.strictEqual(statusUsage(L('five_hour',100),now),'5h limit','no reset time known');
console.log('PASS the status bar names the limit its number belongs to');

const fut=new Date(Date.now()+864e5).toISOString();
const top=topLimit({limits:[L('five_hour',0,fut),L('seven_day',100,fut,'Current week (all models)')]});
assert.strictEqual(top.kind,'seven_day','a full week wins over an empty 5-hour window');
console.log('PASS the status bar shows the limit closest to full');
