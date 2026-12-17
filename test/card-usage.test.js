// cardUsage(): the 5-hour and weekly numbers on each account card (ring and More details). Run: npm test
const fs=require('fs'),path=require('path'),os=require('os'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
const home=fs.mkdtempSync(path.join(os.tmpdir(),'card-home-'));process.env.HOME=home;
const stub={workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{state:{focused:true}},env:{appName:'Visual Studio Code'},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={cardUsage,modelSources};',SRC);
const {cardUsage,modelSources}=m.exports.__t;
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'card-usage-'));
const acc={id:'x',label:'X',configDir:dir};
const H=36e5,at=(h)=>new Date(Date.now()+h*H).toISOString();
let n=0;
const write=(limits)=>{fs.writeFileSync(path.join(dir,'.claude.json'),JSON.stringify({cachedUsageUtilization:{fetchedAtMs:Date.now(),utilization:{limits}}}));const t=new Date(Date.now()+(++n)*1000);fs.utimesSync(path.join(dir,'.claude.json'),t,t);};

write([{kind:'five_hour',percent:61.6,resets_at:at(2)},{kind:'seven_day_opus',percent:90,resets_at:at(50)},{kind:'seven_day',percent:35,resets_at:at(70)}]);
let u=cardUsage(acc,{signedIn:true});
assert.deepStrictEqual([u.five.percent,u.weekly.percent],[61,35],'rounded down, as in the Claude Code panel; the all-models weekly limit wins over a model limit');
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
fs.rmSync(dir,{recursive:true,force:true});fs.rmSync(home,{recursive:true,force:true});
