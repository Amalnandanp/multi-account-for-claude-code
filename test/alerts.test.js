// nextLimitAlert(), expiryDue() and limitName(): when usage alerts and the sign-in warning show. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
let envSetting={};
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>envSetting})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={nextLimitAlert,expiryDue,limitName,limitGroup,alertSettings,isExpired,loginState,signedInWith,claudeEnv,resetAlerts,expiryCheckDue,endsSoon,nextExpiryCheckAt,loadLoginState,setMemento:(g)=>{memento=g}};',SRC);
const {nextLimitAlert,expiryDue,limitName,limitGroup,alertSettings,isExpired,loginState,signedInWith,claudeEnv,resetAlerts,expiryCheckDue,endsSoon,nextExpiryCheckAt,loadLoginState,setMemento}=m.exports.__t;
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
assert.deepStrictEqual(alertSettings(),{fiveHour:true,weekly:true,levels:[80,100],signIn:true,sessionReset:true,fastUse:false},'on by default, alerts from 80%');
console.log('PASS limit names and defaults');

const acc={id:'e1'},inf={signedIn:true};
assert(!isExpired(acc,inf,now),'unknown: not expired');
loginState.set('e1',{expiresAt:now+H,loggedIn:true,checkedAt:now});assert(!isExpired(acc,inf,now));
// Claude Code keeps saying loggedIn: true after loginExpiresAt passes, so the date decides, once confirmed.
loginState.set('e1',{expiresAt:now-H,loggedIn:true,checkedAt:now-2*H});assert(!isExpired(acc,inf),'passed only since the last answer: not yet (Claude may have renewed it)');
assert(expiryCheckDue(loginState.get('e1'),now),'...so it is asked again at once');
loginState.set('e1',{expiresAt:now-H,loggedIn:true,checkedAt:now});assert(isExpired(acc,inf),'the CLI still gives the passed date: expired');
assert(!expiryCheckDue(loginState.get('e1'),now+5*6e4)&&expiryCheckDue(loginState.get('e1'),now+11*6e4),'while expired, asked again every 10 minutes');
loginState.set('e1',{expiresAt:now+30*24*H,loggedIn:true,checkedAt:now+11*6e4});assert(!isExpired(acc,inf),'a later end date clears it');
loginState.set('e1',{expiresAt:0,loggedIn:false,checkedAt:now});assert(isExpired(acc,inf),'CLI says logged out');
assert(!isExpired(acc,{signedIn:false}),'a signed-out account is not "expired"');
// With a saved end date, nothing is asked until its last 2 days start, then when its last day starts and once it passes.
let st={expiresAt:now+20*D,loggedIn:true,checkedAt:now};
assert(!expiryCheckDue(st,now+6*H)&&!expiryCheckDue(st,now+17*D),'a far end date: no runs at start-up or every 6 hours');
assert(expiryCheckDue(st,now+18*D+H),'its last 2 days start: ask once (the card, or a renewed date)');
st={...st,checkedAt:now+18*D+H};assert(!expiryCheckDue(st,now+18*D+9*H));
assert.strictEqual(nextExpiryCheckAt(st,now+18*D+2*H),now+19*D,'timer: start of the last day');
assert.deepStrictEqual([now+17*D,now+18*D+H,now+20*D+1].map((t)=>endsSoon(st,t)),[0,st.expiresAt,0],'the card has the end date for the last 2 days only');
assert.strictEqual(endsSoon({...st,loggedIn:false},now+19*D),0,'not once signed out');
assert(expiryCheckDue(st,now+19*D+H),'its last day starts: ask once (warning, or a renewed date)');
st={...st,checkedAt:now+19*D+H};assert(!expiryCheckDue(st,now+19*D+2*H)&&expiryCheckDue(st,now+20*D+6e4),'then again once it has passed');
assert.strictEqual(nextExpiryCheckAt({expiresAt:now+20*D,loggedIn:true,checkedAt:now},now),now+18*D,'timer: start of the last 2 days');
assert.strictEqual(nextExpiryCheckAt(st,now+19*D+2*H),now+20*D,'timer: the end itself');
assert.strictEqual(nextExpiryCheckAt({expiresAt:now-H,loggedIn:true,checkedAt:now},now),Infinity,'no timer once run out');
st={expiresAt:0,loggedIn:true,checkedAt:now};assert(!expiryCheckDue(st,now+5*H)&&expiryCheckDue(st,now+6*H),'no end date: every 6 hours');
assert(expiryCheckDue(undefined,now),'new account or new install: ask now');
loginState.clear();
console.log('PASS expired overlay once a confirmed loginExpiresAt has passed or the CLI says signed out, until a new date or sign-in');
// Saved answers load at start-up, so the overlay shows as soon as VS Code opens, before any `claude auth status` run.
setMemento({get:(k)=>k==='signIn.state'?{e1:{expiresAt:now-H,loggedIn:true,checkedAt:now},bad:{expiresAt:1}}:undefined,update:()=>Promise.resolve()});
loadLoginState();assert(isExpired(acc,inf),'expired at start-up from the saved answer');assert(!loginState.has('bad'),'malformed entries are skipped');
loginState.clear();setMemento(undefined);
console.log('PASS the expired overlay shows at start-up from the last saved answer');

// signedInWith(): only what `claude auth status --json` states outright (shapes seen from Claude Code 2.1.345).
const sub={loggedIn:true,authMethod:'claude.ai',apiProvider:'firstParty',subscriptionType:'team'};
assert.deepStrictEqual(signedInWith(sub),{value:'Claude subscription',note:''});
assert.deepStrictEqual(signedInWith({...sub,apiKeySource:'ANTHROPIC_API_KEY'}),{value:'Claude subscription',note:'ANTHROPIC_API_KEY is also set'},'both found: names both, not which one is used');
assert.deepStrictEqual(signedInWith({...sub,apiKeySource:'somethingNew'}),{value:'Claude subscription',note:'An API key is also set'});
assert.deepStrictEqual(signedInWith({loggedIn:true,authMethod:'api_key',apiProvider:'firstParty',apiKeySource:'ANTHROPIC_API_KEY'}),{value:'API key',note:'From ANTHROPIC_API_KEY'});
assert.deepStrictEqual(signedInWith({loggedIn:true,authMethod:'third_party',apiProvider:'bedrock'}),{value:'Amazon Bedrock',note:''});
assert.strictEqual(signedInWith({loggedIn:true,authMethod:'none',apiProvider:'firstParty',apiKeySource:'apiKeyHelper'}),undefined,'apiKeyHelper alone: unsure, hidden');
assert.strictEqual(signedInWith({loggedIn:true,authMethod:'third_party',apiProvider:'other'}),undefined,'unknown provider: hidden');
assert.strictEqual(signedInWith({loggedIn:false,authMethod:'none'}),undefined);
assert.strictEqual(signedInWith(undefined),undefined);
console.log('PASS Signed in with: shown only when certain');

envSetting={globalValue:[{name:'ANTHROPIC_API_KEY',value:'k'},{name:'CLAUDE_CONFIG_DIR',value:'/elsewhere'},{name:'',value:'x'}],workspaceValue:[{name:'FROM_PROJECT',value:'1'}]};
const env=claudeEnv({configDir:'/tmp/acc-a'});
assert.strictEqual(env.ANTHROPIC_API_KEY,'k','claude runs get the User claudeCode.environmentVariables');
assert.strictEqual(env.CLAUDE_CONFIG_DIR,'/tmp/acc-a','the account folder always wins');
assert.strictEqual(env.FROM_PROJECT,undefined,'a project value is never used');
envSetting={};
console.log('PASS claude runs get the User environment variables, never the project ones');

// resetAlerts(): a limit seen at 100% is announced once, after its reset time.
{
  const lim5=(percent,at)=>({kind:'five_hour',label:'Current session',percent,resetsAt:new Date(at).toISOString()});
  let r=resetAlerts(undefined,[lim5(60,now+H)],now);
  assert.deepStrictEqual(r,{record:{},due:[]},'not full: nothing remembered');
  r=resetAlerts(undefined,[lim5(100,now+H)],now);
  assert.deepStrictEqual(r.due,[]);assert.strictEqual(r.record.five_hour,now+H,'full: its reset time is remembered');
  const later=resetAlerts(r.record,[lim5(100,now+H)],now+H+60000);
  assert.deepStrictEqual(later,{record:{},due:['five_hour']},'after the reset: announced once, then forgotten');
  assert.deepStrictEqual(resetAlerts(later.record,[],now+H+120000).due,[],'not announced twice');
  assert.deepStrictEqual(resetAlerts(r.record,[],now+H+13*H).due,[],'too late (VS Code closed for long): not announced');
  assert.deepStrictEqual(resetAlerts(undefined,[{kind:'extra',label:'x',percent:100,resetsAt:new Date(now+H).toISOString()}],now).record,{},'unknown limits are ignored');
  console.log('PASS session reset: only after a limit was full, once, soon after it resets');
}

