// nextLimitAlert(), expiryDue() and limitName(): when usage alerts and the sign-in warning show. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
let envSetting={};
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>envSetting})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={nextLimitAlert,expiryDue,limitName,limitGroup,alertSettings,isExpired,loginState,signedInWith,claudeEnv,resetAlerts};',SRC);
const {nextLimitAlert,expiryDue,limitName,limitGroup,alertSettings,isExpired,loginState,signedInWith,claudeEnv,resetAlerts}=m.exports.__t;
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
loginState.set('e1',{expiresAt:now-H,loggedIn:true,checkedAt:now});assert(!isExpired(acc,inf,now),'a passed loginExpiresAt alone is not expired: Claude renews it when used');
loginState.set('e1',{expiresAt:0,loggedIn:false,checkedAt:now});assert(isExpired(acc,inf,now),'CLI says logged out');
assert(!isExpired(acc,{signedIn:false},now),'a signed-out account is not "expired"');
console.log('PASS expired overlay only when the CLI says a signed-in account is signed out');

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

