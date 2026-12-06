// nextLimitAlert(), expiryDue() and limitName(): when usage alerts and the sign-in warning show. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={nextLimitAlert,expiryDue,limitName,limitGroup,alertSettings,isExpired,loginState};',SRC);
const {nextLimitAlert,expiryDue,limitName,limitGroup,alertSettings,isExpired,loginState}=m.exports.__t;
const H=36e5,now=Date.UTC(2026,11,20,12),L=[50,80,100];
const reset=new Date(now+3*H).toISOString(),next=new Date(now+8*H).toISOString();
const lim=(percent,resetsAt=reset)=>({kind:'five_hour',label:'Current session',percent,resetsAt});

assert.strictEqual(nextLimitAlert(lim(40),L,undefined,now).level,0);
let r=nextLimitAlert(lim(55),L,undefined,now);assert.strictEqual(r.level,50);
assert.strictEqual(nextLimitAlert(lim(60),L,r.record,now).level,0,'50% shows once');
r=nextLimitAlert(lim(85),L,r.record,now);assert.strictEqual(r.level,80);
r=nextLimitAlert(lim(100),L,r.record,now);assert.strictEqual(r.level,100);
assert.strictEqual(nextLimitAlert(lim(100),L,r.record,now).level,0,'100% shows once');
console.log('PASS each level shows once per limit window, highest crossed level only');
assert.strictEqual(nextLimitAlert(lim(92),L,undefined,now).level,80,'jumping past two levels shows one alert');
assert.strictEqual(nextLimitAlert(lim(92),[50],undefined,now).level,50,'only the picked levels');
assert.strictEqual(nextLimitAlert(lim(99),[],undefined,now).level,0,'no levels, no alerts');
console.log('PASS only picked levels; a jump shows one alert');
const shifted=new Date(now+3*H+5*6e4).toISOString();
assert.strictEqual(nextLimitAlert(lim(85,shifted),L,{resetsAt:reset,level:80},now).level,0,'same window despite a slightly different reset time');
assert.strictEqual(nextLimitAlert(lim(55,next),L,{resetsAt:reset,level:100},now).level,50,'a new window starts again');
assert.strictEqual(nextLimitAlert(lim(95,new Date(now-H).toISOString()),L,undefined,now).level,0,'an old copy past its reset shows nothing');
console.log('PASS a new limit window starts again; stale numbers are ignored');

const D=864e5;
assert(expiryDue(now+20*H,undefined,now)&&!expiryDue(now+2*D,undefined,now)&&!expiryDue(now-H,undefined,now)&&!expiryDue(NaN,undefined,now));
assert(!expiryDue(now+20*H,now+20*H,now),'warned once per expiry date');
console.log('PASS sign-in warning only in the last day, once per expiry date');

assert.strictEqual(limitGroup('session'),'fiveHour');assert.strictEqual(limitGroup('seven_day_opus'),'weekly');assert.strictEqual(limitGroup('extra'),'');
assert.strictEqual(limitName({kind:'five_hour',label:'Current session'}),'5-hour limit');
assert.strictEqual(limitName({kind:'weekly_all',label:'Current week (all models)'}),'weekly limit');
assert.strictEqual(limitName({kind:'weekly_opus',label:'Current week (Opus)'}),'weekly Opus limit');
assert.deepStrictEqual(alertSettings(),{fiveHour:true,weekly:true,levels:[80,100],signIn:true},'on by default, alerts from 80%');
console.log('PASS limit names and defaults');

const acc={id:'e1'},inf={signedIn:true};
assert(!isExpired(acc,inf,now),'unknown: not expired');
loginState.set('e1',{expiresAt:now+H,loggedIn:true,checkedAt:now});assert(!isExpired(acc,inf,now));
loginState.set('e1',{expiresAt:now-H,loggedIn:true,checkedAt:now});assert(isExpired(acc,inf,now),'past expiry');
loginState.set('e1',{expiresAt:0,loggedIn:false,checkedAt:now});assert(isExpired(acc,inf,now),'CLI says logged out');
assert(!isExpired(acc,{signedIn:false},now),'a signed-out account is not "expired"');
console.log('PASS expired overlay only for a signed-in account whose sign-in ran out');
