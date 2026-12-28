// cardUsage(): the 5-hour and weekly numbers on each account card (ring and More details). Run: npm test
const fs=require('fs'),path=require('path'),os=require('os'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'card-home-'));process.env.HOME=home;
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={cardUsage,modelSources,doubleUntil,workedSince,getOwners:()=>owners};',SRC);
const {cardUsage,modelSources,doubleUntil,workedSince,getOwners}=m.exports.__t;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'card-usage-'));
const acc={id:'x',label:'X',configDir:dir};
const H=36e5,at=(h)=>new Date(Date.now()+h*H).toISOString();
let n=0;
const write=(limits)=>{fs.writeFileSync(path.join(dir,'.claude.json'),JSON.stringify({cachedUsageUtilization:{fetchedAtMs:Date.now(),utilization:{limits}}}));const t=new Date(Date.now()+(++n)*1000);fs.utimesSync(path.join(dir,'.claude.json'),t,t);};

write([{kind:'five_hour',percent:61.6,resets_at:at(2)},{kind:'seven_day_opus',percent:90,resets_at:at(50)},{kind:'seven_day',percent:35,resets_at:at(70)}]);
let u=cardUsage(acc,{signedIn:true});
assert.deepStrictEqual([u.five.percent,u.weekly.percent],[62,35],'rounded up, as Claude shows it; the all-models weekly limit wins over a model limit');
write([{kind:'session',percent:7,percent_precise:6.1,resets_at:at(2)}]);
assert.strictEqual(cardUsage(acc,{signedIn:true}).five.percent,7,'the whole % Claude saved, not the exact one');
assert.strictEqual(cardUsage(acc,{signedIn:false}),null,'nothing for a signed-out account');
assert.strictEqual(u.five.pace,undefined,'no pace on the 5-hour session');
assert.strictEqual(u.weekly.pace,'under','weekly: 35% used with 58% of the week gone');
assert.strictEqual(u.weekly.time,58.3,'the tick sits at the time gone');
console.log('PASS card shows the 5-hour and the all-models weekly limit, with weekly pace');

write([{kind:'five_hour',percent:95,resets_at:at(-1)},{kind:'seven_day',percent:40,resets_at:at(20)}]);
u=cardUsage(acc,{signedIn:true});
assert.deepStrictEqual(u.five,{percent:0,resetsAt:'',level:''},'a limit past its reset reads 0%');
assert.strictEqual(u.weekly.percent,40);
write([]);
assert.strictEqual(cardUsage(acc,{signedIn:true}),null,'no limits, no ring');
console.log('PASS a reset limit reads 0%; no saved usage means no ring');

// modelSources(): the Claude desktop app's sessions in the default folder go to the account it is signed in as.
const def={id:'d',label:'Default',configDir:'',profile:{accountUuid:'u-def'}};
const per={id:'p',label:'Personal',configDir:path.join(home,'.claude-p'),profile:{accountUuid:'u-per'}};
const signedIn=(uuid)=>fs.writeFileSync(path.join(home,'.claude.json'),JSON.stringify({oauthAccount:{emailAddress:'a@example.com',accountUuid:uuid}}));
signedIn('u-per');
assert.deepStrictEqual(modelSources(def,[def,per]),[{folder:path.join(home,'.claude'),skip:['claude-desktop']}],'left out of the default folder\'s account');
assert.deepStrictEqual(modelSources(per,[def,per]),[{folder:per.configDir},{folder:path.join(home,'.claude'),only:['claude-desktop']}],'added to the desktop app\'s account');
signedIn('u-def');
assert.deepStrictEqual(modelSources(def,[def,per]),[{folder:path.join(home,'.claude')}],'nothing moves while the desktop app uses the default folder\'s own account');
assert.deepStrictEqual(modelSources(per,[def,per]),[{folder:per.configDir}]);
console.log('PASS Models: desktop app sessions go to the account it is signed in as');

// The holiday offer's (2x) mark: these plans only, and only while it runs.
const END=Date.UTC(2027,0,4,0),START=Date.UTC(2026,11,21,19);
assert.strictEqual(doubleUntil('Pro',END-1),END);assert.strictEqual(doubleUntil('Team',START),END);
assert.strictEqual(doubleUntil('Pro',END),0,'gone when the offer ends');assert.strictEqual(doubleUntil('Pro',START-1),0);
for(const p of ['Enterprise','Free',undefined])assert.strictEqual(doubleUntil(p,END-1),0,'not every plan has it');
write([{kind:'session',percent:7,resets_at:at(2)},{kind:'weekly_all',percent:10,resets_at:at(70)}]);
const realNow=Date.now;
Date.now=()=>END-36e5;u=cardUsage(acc,{signedIn:true,plan:'Pro'});
assert.deepStrictEqual([u.five.double,u.weekly.double],[END,END],'both limits are marked');
Date.now=()=>END+1;u=cardUsage(acc,{signedIn:true,plan:'Pro'});
assert.deepStrictEqual([u.five.double,u.weekly.double],[undefined,undefined],'and neither after the offer');
Date.now=realNow;
console.log('PASS (2x) shows on the plans with the offer until it ends');

// workedSince(): a desktop app chat in the default folder counts for its own account only.
const setOwners=(list)=>Object.assign(getOwners(),{at:Date.now(),list});
const chats=path.join(home,'.claude','projects','p');fs.mkdirSync(chats,{recursive:true});
const chat=(id,entry)=>fs.writeFileSync(path.join(chats,id+'.jsonl'),JSON.stringify({entrypoint:entry,message:{content:'"entrypoint":"cli"'}})+'\n');
fs.writeFileSync(path.join(home,'.claude-multi-account.json'),JSON.stringify({version:1,accounts:[def,per]}));
setOwners({any:true,has:(u)=>u==='u-per',of:(id)=>(id==='app1'?'u-per':'')});
chat('app1','claude-desktop');
assert.strictEqual(workedSince(per,0),true,'the account that made the chat');
assert.strictEqual(workedSince(def,0),false,'not the default folder\'s account');
chat('term1','cli');
assert.strictEqual(workedSince(def,0),true,'a terminal chat counts for the folder\'s account');
assert.strictEqual(workedSince(per,Date.now()+60000),false,'nothing since then');
console.log('PASS use in the desktop app refreshes the account that made the chat');

fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});
