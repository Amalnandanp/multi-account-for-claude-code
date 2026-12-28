// statusUsage(), resetShort(): the status bar names its limit and says which day it resets.
// fullLevel(), weeklyPace(): bar colour by how full a limit is, and weekly pace. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={statusUsage,resetShort,topLimit,fullLevel,weeklyPace,cardResetText,cardLimitName};',SRC);
const {statusUsage,resetShort,topLimit,fullLevel,weeklyPace,cardResetText,cardLimitName}=m.exports.__t;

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
assert.strictEqual(statusUsage(L('five_hour',42.4),now),'5h 43%','rounded up, as Claude shows it');
assert.strictEqual(statusUsage(L('seven_day',87,'','Current week (all models)'),now),'week 87%');
assert.strictEqual(statusUsage(L('seven_day_opus',91,'','Current week (Opus)'),now),'Opus week 91%');
assert.strictEqual(statusUsage(L('seven_day',100,at(4,17,30),'Current week (all models)'),now),'week limit · resets Sun 5:30 pm');
assert.strictEqual(statusUsage(L('five_hour',99.6,at(0,10,25)),now),'5h 100%','shown as Claude does; the limit itself is not reached yet');
assert.strictEqual(statusUsage(L('five_hour',100,at(0,10,25)),now),'5h limit · resets in 25 min','100% is reached');
assert.strictEqual(statusUsage(L('five_hour',100),now),'5h limit','no reset time known');
console.log('PASS the status bar names the limit its number belongs to');

const fut=new Date(Date.now()+864e5).toISOString();
const top=topLimit({limits:[L('five_hour',0,fut),L('seven_day',100,fut,'Current week (all models)')]});
assert.strictEqual(top.kind,'seven_day','a full week wins over an empty 5-hour window');
console.log('PASS the status bar shows the limit closest to full');

assert.deepStrictEqual([0,74,75,89,90,99,99.5,100].map(fullLevel),['','','warm','warm','hot','hot','hot','full']);
console.log('PASS bars turn warm from 75%, peach from 90% and pale red at 100%');

// The week resets in 4 days, so 3 of its 7 days (42.9%) have passed.
const reset4=new Date(now+4*864e5).toISOString();
assert.deepStrictEqual(weeklyPace(20,reset4,now),{time:42.9,pace:'under'},'well under the time gone');
assert.strictEqual(weeklyPace(45,reset4,now).pace,'on','within 5 points of the time gone');
assert.strictEqual(weeklyPace(60,reset4,now).pace,'ahead','will run out before the reset');
assert.strictEqual(weeklyPace(5,new Date(now+6.5*864e5).toISOString(),now),null,'no pace in the first day of the week');
assert.strictEqual(weeklyPace(100,reset4,now),null,'no pace once the limit is reached');
assert.strictEqual(weeklyPace(99.7,reset4,now).pace,'ahead','99.7% shows as 99%, so pace still shows');
assert.strictEqual(weeklyPace(30,'',now),null,'no pace without a reset time');
assert.strictEqual(weeklyPace(30,new Date(now-1e3).toISOString(),now),null,'no pace after the reset');
console.log('PASS weekly pace compares use with the time gone, from a day into the week');

assert.strictEqual(cardResetText(at(0,11,36),now),'Resets in 1 hr 36 min');
assert.strictEqual(cardResetText(at(0,17,30),now),'Resets today · 5:30 pm');
assert.strictEqual(cardResetText(at(6,20,59),now),'Resets Tue 22 Dec · 8:59 pm');
assert.strictEqual(cardLimitName(L('five_hour',1)),'5-hour session');
assert.strictEqual(cardLimitName(L('seven_day',1,'','Current week (all models)')),'Weekly limit');
assert.strictEqual(cardLimitName(L('seven_day_opus',1,'','Current week (Opus)')),'Weekly Opus limit');
console.log('PASS the hover card uses the account card\'s limit names and reset texts');
