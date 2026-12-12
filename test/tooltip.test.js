// tooltipFor(): no avatar card when signed out; "Switch account" only when another signed-in account exists. Run: npm test
const fs=require('fs'),path=require('path'),Module=require('module'),assert=require('assert');
const SRC = process.argv[2] || path.join(__dirname, '..', 'src', 'extension.js');
class MD{constructor(){this.value=''}appendMarkdown(t){this.value+=t;return this}appendText(t){this.value+=t.replace(/[\\`*_{}[\]()#+\-.!<>]/g,'\\$&');return this}}
const stub={MarkdownString:MD,workspace:{getConfiguration:()=>({get:()=>undefined,inspect:()=>({})})},window:{activeColorTheme:{kind:2},state:{focused:true}},extensions:{getExtension:()=>undefined},commands:{executeCommand:()=>Promise.resolve()}};
const o=Module._load;Module._load=function(r,...a){return r==='vscode'?stub:o.call(this,r,...a)};
const m=new Module(SRC,null);m.filename=SRC;m.paths=Module._nodeModulePaths(path.dirname(SRC));m._compile(fs.readFileSync(SRC,'utf8')+'\nmodule.exports.__t={tooltipFor,closeOtherTips,tipViews};',SRC);
const {tooltipFor,closeOtherTips,tipViews}=m.exports.__t;
const lim={limits:[{label:'Current session',percent:10}],fetchedAt:Date.now()};
const none=tooltipFor({label:'Default'},{signedIn:false},undefined,false,{canSwitch:false,anySignedIn:false}).value;
assert(!none.includes('<img')&&none.includes('No Claude account signed in')&&none.includes('Add account')&&!none.includes('Switch'));
const out=tooltipFor({label:'Personal'},{signedIn:false},undefined,false,{canSwitch:true,anySignedIn:true}).value;
assert(!out.includes('<img')&&out.includes('Personal')&&out.includes('Sign in')&&out.includes('Switch account'));
const one=tooltipFor({label:'Work'},{signedIn:true,email:'w@x.com',plan:'Team'},lim,false,{canSwitch:false}).value;
assert(one.includes('<img')&&!one.includes('Switch account')&&one.includes('Refresh'));
const two=tooltipFor({label:'Work'},{signedIn:true,email:'w@x.com',plan:'Team'},lim,false,{canSwitch:true}).value;
assert(two.includes('Switch account'));
console.log('PASS nothing signed in: no avatar card, Add account + Settings only');
console.log('PASS active signed out, another signed in: no card, Sign in + Switch');
console.log('PASS one signed-in account: no Switch account; two: Switch shown');
const sent=[];const fake=(n)=>({view:{webview:{postMessage:(x)=>sent.push(n+':'+x.type)}}});
const va=fake('accounts'),vu=fake('usage'),vs=fake('settings');[va,vu,vs].forEach((v)=>tipViews.add(v));
closeOtherTips(vs);
assert.deepStrictEqual(sent,['accounts:hideTip','usage:hideTip']);
console.log('PASS a tooltip opening in one view closes the tooltips in the other views');
