var Xs=new TextEncoder,Ys=new TextDecoder("utf-8"),ue=null,$t=null,qt="﷐",Qs=/[\uD800-\uDFFF]/u;function eo(e){if(!Qs.test(e)&&!e.includes(qt))return e;let t="";for(let n=0;n<e.length;n+=1){let i=e.charCodeAt(n);if(i===64976)t+="﷐fdd0";else if(i>=55296&&i<=56319){let r=n+1<e.length?e.charCodeAt(n+1):0;if(r>=56320&&r<=57343)t+=e.slice(n,n+2),n+=1;else t+=`﷐${i.toString(16).padStart(4,"0")}`}else if(i>=56320&&i<=57343)t+=`﷐${i.toString(16).padStart(4,"0")}`;else t+=e[n]}return t}function to(e){let t=/\\u[dD][89a-fA-F][0-9a-fA-F]{2}/.test(e),n=e.includes(qt)||/\\u[fF][dD][dD]0/.test(e);if(!t&&!n)return e;let i=e.replaceAll(qt,"﷐fdd0").replace(/\\u[fF][dD][dD]0/g,"﷐fdd0");return i=i.replace(/\\\\|\\u([dD][89aAbB][0-9a-fA-F]{2})\\u([dD][c-fC-F][0-9a-fA-F]{2})|\\u([dD][89a-fA-F][0-9a-fA-F]{2})/g,(r,s,o,a)=>{if(s&&o)return r;if(a)return`﷐${a.toLowerCase()}`;return r}),i}function no(e){if(!e.includes(qt))return e;return e.replace(/\uFDD0(fdd0|d[89a-f][0-9a-f]{2})/gi,(t,n)=>{let i=n.toLowerCase();return i==="fdd0"?"\\ufdd0":`\\u${i}`})}function ji(e){let t=no(e),n=JSON.parse(t);if(n&&typeof n==="object"&&"__wasm_error"in n&&typeof n.__wasm_error==="string")throw Error(`Jiku WASM error: ${n.__wasm_error}`);return n}function io(){let e=import.meta.url;return[new URL("../../wasm/jiku_wasm.wasm",e),new URL("./jiku_wasm.wasm",e),new URL("../jiku_wasm.wasm",e),new URL("../../jiku_wasm.wasm",e),new URL("../wasm/jiku_wasm.wasm",e),new URL("../../dist/jiku_wasm.wasm",e)]}function Ii(){let e=globalThis.process;if(!e?.getBuiltinModule)return null;let t=e.getBuiltinModule("node:fs");if(!t?.existsSync||!t.readFileSync)return null;for(let n of io())try{if(t.existsSync(n))return t.readFileSync(n)}catch{}return null}function Ei(e){if(e instanceof ArrayBuffer)return e;let t=e instanceof Uint8Array?e:new Uint8Array(e.buffer,e.byteOffset,e.byteLength),n=new Uint8Array(t.byteLength);return n.set(t),n.buffer}function In(e){let t=new WebAssembly.Module(Ei(e));return new WebAssembly.Instance(t,{}).exports}function Ri(){if(ue)return ue;let e=Ii();if(!e)throw Error("Jiku WASM engine is not initialized. In browsers, call `await initJikuWasm(wasmUrl)` before invoking Jiku APIs.");return ue=In(e),ue}function Ti(e){if(ue)return;if(e instanceof WebAssembly.Module){ue=new WebAssembly.Instance(e,{}).exports;return}ue=In(e)}function jt(e){return("instance"in e?e.instance:e).exports}async function En(e){if(ue)return;if($t)return $t;return $t=(async()=>{try{if(e instanceof WebAssembly.Module){Ti(e);return}if(e===void 0){let i=Ii();if(i){ue=In(i);return}let r=new URL("./jiku_wasm.wasm",import.meta.url),s=await fetch(r);if(!s.ok)throw Error(`Failed to fetch Jiku WASM from ${r}: HTTP ${s.status}`);let o=await s.arrayBuffer(),a=await WebAssembly.instantiate(o,{});ue=jt(a);return}if(typeof e==="string"||e instanceof URL){let i=await fetch(e);if(!i.ok)throw Error(`Failed to fetch Jiku WASM from ${String(e)}: HTTP ${i.status}`);if(typeof WebAssembly.instantiateStreaming==="function")try{let o=await WebAssembly.instantiateStreaming(i.clone(),{});ue=jt(o);return}catch{}let r=await i.arrayBuffer(),s=await WebAssembly.instantiate(r,{});ue=jt(s);return}if(e instanceof ArrayBuffer||ArrayBuffer.isView(e)){let i=await WebAssembly.instantiate(Ei(e),{});ue=jt(i);return}let t=await e.arrayBuffer(),n=await WebAssembly.instantiate(t,{});ue=jt(n)}finally{$t=null}})(),$t}function zt(e,t){let n=Xs.encode(t),i=n.length;if(i===0)return{ptr:0,len:0};let r=e.jiku_alloc(i);return new Uint8Array(e.memory.buffer,r,i).set(n),{ptr:r,len:i}}function Di(e,t){if(t===0)return"";let n=e.jiku_result_ptr();return Ys.decode(new Uint8Array(e.memory.buffer,n,t))}function mt(e,t){let n=Ri(),i=eo(t),r=zt(n,e),s=zt(n,i);try{let o=n.jiku_invoke(r.ptr,r.len,s.ptr,s.len),a=Di(n,o);return ji(a)}finally{if(r.len>0)n.jiku_free(r.ptr,r.len);if(s.len>0)n.jiku_free(s.ptr,s.len)}}function K(e,t){let n=Ri(),i=to(JSON.stringify(t)),r=zt(n,e),s=zt(n,i);try{let o=n.jiku_invoke(r.ptr,r.len,s.ptr,s.len),a=Di(n,o);return ji(a)}finally{if(r.len>0)n.jiku_free(r.ptr,r.len);if(s.len>0)n.jiku_free(s.ptr,s.len)}}function ro(e,t){let n={};for(let i of e)for(let r of i.blocks){for(let s of r.statements){if(s.kind!=="property")continue;let o=t({blockType:r.type},s);if(o!==void 0)n[`${r.type}\x00\x00${s.key.join(".")}`]=o}for(let s of r.sections)for(let o of s.statements){if(o.kind!=="property")continue;let a=t({blockType:r.type,sectionKind:s.kind},o);if(a!==void 0)n[`${r.type}\x00${s.kind??""}\x00${o.key.join(".")}`]=a}}return n}function It(e,t,n={}){let i=n.orderedPropertyGroup?ro([e,t],n.orderedPropertyGroup):void 0;return K("core.diff",{before:e,after:t,...i&&Object.keys(i).length>0?{orderedGroups:i}:{}})}function Ye(e){return mt("core.is_bare_ident",e)}function Ut(e,t={}){return K("core.format_value",{value:e,indent:t.indent??0,inline:t.inline??!1})}function gt(e){return K("core.format_block",e)}function Me(e){return K("core.format",e)}function so(e,t){if(e.header&&t.header)if(t.header.comments)e.header.comments=t.header.comments;else delete e.header.comments;for(let n=0;n<e.properties.length&&n<t.properties.length;n+=1){let i=t.properties[n].comments;if(i)e.properties[n].comments=i;else delete e.properties[n].comments}for(let n=0;n<e.blocks.length&&n<t.blocks.length;n+=1){let i=e.blocks[n],r=t.blocks[n];if(r.comments)i.comments=r.comments;else delete i.comments;for(let s=0;s<i.statements.length&&s<r.statements.length;s+=1){let o=r.statements[s].comments;if(o)i.statements[s].comments=o;else delete i.statements[s].comments}for(let s=0;s<i.sections.length&&s<r.sections.length;s+=1){let o=i.sections[s],a=r.sections[s];if(a.comments)o.comments=a.comments;else delete o.comments;for(let c=0;c<o.statements.length&&c<a.statements.length;c+=1){let l=a.statements[c].comments;if(l)o.statements[c].comments=l;else delete o.statements[c].comments}}}if(t.trailingComments&&t.trailingComments.length>0)e.trailingComments=t.trailingComments;else delete e.trailingComments}function Qe(e,t){let n=K("core.transfer_comments",{source:e,target:t});so(t,n)}var oo=/\.(?:md|markdown)$/i;function me(e){return oo.test(e)}function we(e){return mt("core.extract_markdown",e)}function et(e){if(!e.includes("jiku")&&!e.includes("JIKU")&&!e.includes("Jiku"))return!1;return we(e).hasJiku}function tt(e,t){return K("core.remap_span",{span:e,map:t})}function Et(e,t){return K("core.remap_ast",{ast:e,map:t})}function ht(e,t,n){if(t.length===0)return e;return K("core.replace_markdown_fences",{markdown:e,fences:t,replacements:n})}function Ke(e){return mt("core.parse",e)}var Wt,uo={lang:void 0,message:void 0,abortEarly:void 0,abortPipeEarly:void 0};function Ci(e){if(!e&&!Wt)return uo;return{lang:e?.lang??Wt?.lang,message:e?.message,abortEarly:e?.abortEarly??Wt?.abortEarly,abortPipeEarly:e?.abortPipeEarly??Wt?.abortPipeEarly}}var po;function fo(e){return po?.get(e)}var mo;function go(e){return mo?.get(e)}var ho;function yo(e,t){return ho?.get(e)?.get(t)}function Dn(e){let t=typeof e;if(t==="string")return`"${e}"`;if(t==="number"||t==="bigint"||t==="boolean")return`${e}`;if(t==="object"||t==="function")return(e&&Object.getPrototypeOf(e)?.constructor?.name)??"null";return t}function F(e,t,n,i,r){let s=r&&"input"in r?r.input:n.value,o=r?.expected??e.expects??null,a=r?.received??Dn(s),c={kind:e.kind,type:e.type,input:s,expected:o,received:a,message:`Invalid ${t}: ${o?`Expected ${o} but r`:"R"}eceived ${a}`,requirement:e.requirement,path:r?.path,issues:r?.issues,lang:i.lang,abortEarly:i.abortEarly,abortPipeEarly:i.abortPipeEarly},l=e.kind==="schema",u=r?.message??e.message??yo(e.reference,c.lang)??(l?go(c.lang):null)??i.message??fo(c.lang);if(u!==void 0)c.message=typeof u==="function"?u(c):u;if(l)n.typed=!1;if(n.issues)n.issues.push(c);else n.issues=[c]}function Rn(e,t){return e===t||Number.isNaN(e)&&Number.isNaN(t)}function ko(e,t){return Object.prototype.hasOwnProperty.call(e,t)&&t!=="__proto__"&&t!=="prototype"&&t!=="constructor"}function Ht(e,t){let n=[...new Set(e)];if(n.length>1)return`(${n.join(` ${t} `)})`;return n[0]??"never"}function te(e){return e["~standard"]={version:1,vendor:"valibot",validate:(t)=>e["~run"]({value:t},Ci())},e}function Gt(e){if(e.path){let t="";for(let n of e.path)if(typeof n.key==="string"||typeof n.key==="number")if(t)t+=`.${n.key}`;else t+=n.key;else return null;return t}return null}function D(e,t){return{kind:"validation",type:"check",reference:D,async:!1,expects:null,requirement:e,message:t,"~run"(n,i){if(n.typed&&!this.requirement(n.value))F(this,"input",n,i);return n}}}function j(e){return{kind:"metadata",type:"description",reference:j,description:e}}function de(e,t){return{kind:"validation",type:"max_length",reference:de,async:!1,expects:`<=${e}`,requirement:e,message:t,"~run"(n,i){if(n.typed&&n.value.length>this.requirement)F(this,"length",n,i,{received:`${n.value.length}`});return n}}}function ne(e){return{kind:"metadata",type:"metadata",reference:ne,metadata:e}}function ge(e,t){return{kind:"validation",type:"min_entries",reference:ge,async:!1,expects:`>=${e}`,requirement:e,message:t,"~run"(n,i){if(!n.typed)return n;let r=Object.keys(n.value).length;if(n.typed&&r<this.requirement)F(this,"entries",n,i,{received:`${r}`});return n}}}function q(e,t){return{kind:"validation",type:"min_length",reference:q,async:!1,expects:`>=${e}`,requirement:e,message:t,"~run"(n,i){if(n.typed&&n.value.length<this.requirement)F(this,"length",n,i,{received:`${n.value.length}`});return n}}}function Rt(e){return{kind:"validation",type:"non_empty",reference:Rt,async:!1,expects:"!0",message:e,"~run"(t,n){if(t.typed&&t.value.length===0)F(this,"length",t,n,{received:"0"});return t}}}function pe(e,t){return{kind:"validation",type:"regex",reference:pe,async:!1,expects:`${e}`,requirement:e,message:t,"~run"(n,i){if(n.typed&&!this.requirement.test(n.value))F(this,"format",n,i);return n}}}function An(e){return{kind:"validation",type:"safe_integer",reference:An,async:!1,expects:null,requirement:Number.isSafeInteger,message:e,"~run"(t,n){if(t.typed&&!this.requirement(t.value))F(this,"safe integer",t,n);return t}}}function Cn(e,t){return{kind:"validation",type:"starts_with",reference:Cn,async:!1,expects:`"${e}"`,requirement:e,message:t,"~run"(n,i){if(n.typed&&!n.value.startsWith(this.requirement))F(this,"start",n,i,{received:`"${n.value.slice(0,this.requirement.length)}"`});return n}}}function Zt(e){return{kind:"metadata",type:"title",reference:Zt,title:e}}function nt(){return{kind:"transformation",type:"trim",reference:nt,async:!1,"~run"(e){return e.value=e.value.trim(),e}}}var vo={abortEarly:!0};function bo(e,t,n){return typeof e.fallback==="function"?e.fallback(t,n):e.fallback}function Jn(e,t,n){return typeof e.default==="function"?e.default(t,n):e.default}function V(e,t){return te({kind:"schema",type:"array",reference:V,expects:"Array",async:!1,item:e,message:t,"~run"(n,i){let r=n.value;if(Array.isArray(r)){n.typed=!0,n.value=[];for(let s=0;s<r.length;s++){let o=r[s],a=this.item["~run"]({value:o},i);if(a.issues){let c={type:"array",origin:"value",input:r,key:s,value:o};for(let l of a.issues){if(l.path)l.path.unshift(c);else l.path=[c];n.issues?.push(l)}if(!n.issues)n.issues=a.issues;if(i.abortEarly){n.typed=!1;break}}if(!a.typed)n.typed=!1;n.value.push(a.value)}}else F(this,"type",n,i);return n}})}function Be(e){return te({kind:"schema",type:"boolean",reference:Be,expects:"boolean",async:!1,message:e,"~run"(t,n){if(typeof t.value==="boolean")t.typed=!0;else F(this,"type",t,n);return t}})}function Mn(e,t){return te({kind:"schema",type:"custom",reference:Mn,expects:"unknown",async:!1,check:e,message:t,"~run"(n,i){if(this.check(n.value))n.typed=!0;else F(this,"type",n,i);return n}})}function Tn(e,t){if(typeof e===typeof t){if(Rn(e,t)||e instanceof Date&&t instanceof Date&&Rn(+e,+t))return{value:e};if(e&&t&&e.constructor===Object&&t.constructor===Object){let n={...e,...t};for(let i in t)if(Object.prototype.hasOwnProperty.call(e,i)&&Object.prototype.hasOwnProperty.call(t,i)){let r=Tn(e[i],t[i]);if(r.issue)return r;n[i]=r.value}return{value:n}}if(Array.isArray(e)&&Array.isArray(t)){if(e.length===t.length){let n=[...e];for(let i=0;i<e.length;i++){let r=Tn(e[i],t[i]);if(r.issue)return r;n[i]=r.value}return{value:n}}}}return{issue:!0}}function it(e,t){return te({kind:"schema",type:"intersect",reference:it,expects:Ht(e.map((n)=>n.expects),"&"),async:!1,options:e,message:t,"~run"(n,i){if(this.options.length){let r=n.value,s;n.typed=!0;for(let o of this.options){let a=o["~run"]({value:r},i);if(a.issues){if(n.issues)for(let c of a.issues)n.issues.push(c);else n.issues=a.issues;if(i.abortEarly){n.typed=!1;break}}if(!a.typed)n.typed=!1;if(n.typed)if(s)s.push(a.value);else s=[a.value]}if(n.typed){n.value=s[0];for(let o=1;o<s.length;o++){let a=Tn(n.value,s[o]);if(a.issue){F(this,"type",n,i,{received:"unknown"});break}n.value=a.value}}}else F(this,"type",n,i);return n}})}function Bn(e){return te({kind:"schema",type:"lazy",reference:Bn,expects:"unknown",async:!1,getter:e,"~run"(t,n){return this.getter(t.value)["~run"](t,n)}})}function H(e,t){return te({kind:"schema",type:"literal",reference:H,expects:Dn(e),async:!1,literal:e,message:t,"~run"(n,i){if(Rn(n.value,this.literal))n.typed=!0;else F(this,"type",n,i);return n}})}function yt(e,t){return te({kind:"schema",type:"nullable",reference:yt,expects:`(${e.expects} | null)`,async:!1,wrapped:e,default:t,"~run"(n,i){if(n.value===null){if(this.default!==void 0)n.value=Jn(this,n,i);if(n.value===null)return n.typed=!0,n}return this.wrapped["~run"](n,i)}})}function On(e){return te({kind:"schema",type:"number",reference:On,expects:"number",async:!1,message:e,"~run"(t,n){if(typeof t.value==="number"&&!isNaN(t.value))t.typed=!0;else F(this,"type",t,n);return t}})}function v(e,t){return te({kind:"schema",type:"optional",reference:v,expects:`(${e.expects} | undefined)`,async:!1,wrapped:e,default:t,"~run"(n,i){if(n.value===void 0){if(this.default!==void 0)n.value=Jn(this,n,i);if(n.value===void 0)return n.typed=!0,n}return this.wrapped["~run"](n,i)}})}function ie(e,t){return te({kind:"schema",type:"picklist",reference:ie,expects:Ht(e.map(Dn),"|"),async:!1,options:e,message:t,"~run"(n,i){if(this.options.includes(n.value))n.typed=!0;else F(this,"type",n,i);return n}})}function ce(e,t,n){return te({kind:"schema",type:"record",reference:ce,expects:"Object",async:!1,key:e,value:t,message:n,"~run"(i,r){let s=i.value;if(s&&typeof s==="object"){i.typed=!0,i.value={};for(let o in s)if(ko(s,o)){let a=s[o],c=this.key["~run"]({value:o},r);if(c.issues){let u={type:"object",origin:"key",input:s,key:o,value:a};for(let d of c.issues)d.path=[u],i.issues?.push(d);if(!i.issues)i.issues=c.issues;if(r.abortEarly){i.typed=!1;break}}let l=this.value["~run"]({value:a},r);if(l.issues){let u={type:"object",origin:"value",input:s,key:o,value:a};for(let d of l.issues){if(d.path)d.path.unshift(u);else d.path=[u];i.issues?.push(d)}if(!i.issues)i.issues=l.issues;if(r.abortEarly){i.typed=!1;break}}if(!c.typed||!l.typed)i.typed=!1;if(c.typed)i.value[c.value]=l.value}}else F(this,"type",i,r);return i}})}function A(e,t){return te({kind:"schema",type:"strict_object",reference:A,expects:"Object",async:!1,entries:e,message:t,"~run"(n,i){let r=n.value;if(r&&typeof r==="object"){n.typed=!0,n.value={};for(let s in this.entries){let o=this.entries[s];if(s in r||(o.type==="exact_optional"||o.type==="optional"||o.type==="nullish")&&o.default!==void 0){let a=s in r?r[s]:Jn(o),c=o["~run"]({value:a},i);if(c.issues){let l={type:"object",origin:"value",input:r,key:s,value:a};for(let u of c.issues){if(u.path)u.path.unshift(l);else u.path=[l];n.issues?.push(u)}if(!n.issues)n.issues=c.issues;if(i.abortEarly){n.typed=!1;break}}if(!c.typed)n.typed=!1;n.value[s]=c.value}else if(o.fallback!==void 0)n.value[s]=bo(o);else if(o.type!=="exact_optional"&&o.type!=="optional"&&o.type!=="nullish"){if(F(this,"key",n,i,{input:void 0,expected:`"${s}"`,path:[{type:"object",origin:"key",input:r,key:s,value:r[s]}]}),i.abortEarly)break}}if(!n.issues||!i.abortEarly){for(let s in r)if(!Object.prototype.hasOwnProperty.call(this.entries,s)){F(this,"key",n,i,{input:s,expected:"never",path:[{type:"object",origin:"key",input:r,key:s,value:r[s]}]});break}}}else F(this,"type",n,i);return n}})}function Z(e){return te({kind:"schema",type:"string",reference:Z,expects:"string",async:!1,message:e,"~run"(t,n){if(typeof t.value==="string")t.typed=!0;else F(this,"type",t,n);return t}})}function Ai(e){let t;if(e)for(let n of e)if(t)for(let i of n.issues)t.push(i);else t=n.issues;return t}function Ln(e,t){return te({kind:"schema",type:"union",reference:Ln,expects:Ht(e.map((n)=>n.expects),"|"),async:!1,options:e,message:t,"~run"(n,i){let r,s,o;for(let a of this.options){let c=a["~run"]({value:n.value},i);if(c.typed)if(c.issues)if(s)s.push(c);else s=[c];else{r=c;break}else if(o)o.push(c);else o=[c]}if(r)return r;if(s){if(s.length===1)return s[0];F(this,"type",n,i,{issues:Ai(s)}),n.typed=!0}else if(o?.length===1)return o[0];else F(this,"type",n,i,{issues:Ai(o)});return n}})}function Xt(){return te({kind:"schema",type:"unknown",reference:Xt,expects:"unknown",async:!1,"~run"(e){return e.typed=!0,e}})}function rt(e,t,n){return te({kind:"schema",type:"variant",reference:rt,expects:"Object",async:!1,key:e,options:t,message:n,"~run"(i,r){let s=i.value;if(s&&typeof s==="object"){let o,a=0,c=this.key,l=[],u=(d,f)=>{for(let k of d.options){if(k.type==="variant")u(k,new Set(f).add(k.key));else{let m=!0,p=0;for(let y of f){let h=k.entries[y];if(y in s?h["~run"]({typed:!1,value:s[y]},vo).issues:h.type!=="exact_optional"&&h.type!=="optional"&&h.type!=="nullish"){if(m=!1,c!==y&&(a<p||a===p&&(y in s)&&!(c in s)))a=p,c=y,l=[];if(c===y)l.push(k.entries[y].expects);break}p++}if(m){let y=k["~run"]({value:s},r);if(!o||!o.typed&&y.typed)o=y}}if(o&&!o.issues)break}};if(u(this,new Set([this.key])),o)return o;F(this,"type",i,r,{input:s[c],expected:Ht(l,"|"),path:[{type:"object",origin:"value",input:s,key:c,value:s[c]}]})}else F(this,"type",i,r);return i}})}function x(...e){return te({...e[0],pipe:e,"~run"(t,n){for(let i of e)if(i.kind!=="metadata"){if(t.issues&&(i.kind==="schema"||i.kind==="transformation")){t.typed=!1;break}if(!t.issues||!n.abortEarly&&!n.abortPipeEarly)t=i["~run"](t,n)}return t}})}function kt(e,t,n){let i=e["~run"]({value:t},Ci(n));return{typed:i.typed,success:!i.issues,output:i.value,issues:i.issues}}function vt(e){for(let t=0;t<e.length;t++){let n=e.charCodeAt(t);if(n<=31||n===127)return!1}return!0}var xo=new Map([[173,"ソフトハイフン"],[8203,"ゼロ幅スペース"],[8288,"ワードジョイナー"],[65279,"BOM"],[8234,"双方向制御文字"],[8235,"双方向制御文字"],[8236,"双方向制御文字"],[8237,"双方向制御文字"],[8238,"双方向制御文字"],[8294,"双方向制御文字"],[8295,"双方向制御文字"],[8296,"双方向制御文字"],[8297,"双方向制御文字"]]),_o=/[\u00AD\u200B\u2060\uFEFF\u202A-\u202E\u2066-\u2069]/g;function Ji(e){let t=new Map;for(let n of e.matchAll(_o)){let i=n[0].charCodeAt(0),r=t.get(i);if(r){r.count+=1;continue}t.set(i,{codePoint:`U+${i.toString(16).toUpperCase().padStart(4,"0")}`,name:xo.get(i)??"不可視文字",index:n.index,count:1})}return[...t.values()]}function Mi(e){return`${e.codePoint}（${e.name}）が ${e.count} 箇所あります（最初の位置: ${e.index+1} 文字目）`}var Oe="[A-Za-z][A-Za-z0-9_-]*",Ve=new RegExp(`^${Oe}$`),Pn="spec://",Nn="ref://",So="code://",wo=`${Pn}${Oe}(?:#${Oe}(?:\\.${Oe}){0,2})?`,Yt=new RegExp(`^${wo}$`);function Kn(e){if(!Yt.test(e))return;let t=e.slice(Pn.length),n=t.indexOf("#");if(n===-1)return{href:e,key:t};return{href:e,key:t.slice(0,n),anchor:t.slice(n+1)}}var $o=500,Bi=`${Nn}${Oe}(?:/${Oe})?(?:#${Oe}(?:\\.${Oe}){0,2})?`,Oi=new RegExp(`^${Bi}$`);function Vn(e){if(e.length>$o||!vt(e)||!Oi.test(e))return;let t=e.slice(Nn.length),n=t.indexOf("#"),i=n===-1?t:t.slice(0,n),r=n===-1?void 0:t.slice(n+1),s=i.indexOf("/"),o=s===-1?i:i.slice(0,s),a=s===-1?void 0:i.slice(s+1);return{href:e,key:o,...a!==void 0?{subkey:a}:{},...r!==void 0?{anchor:r}:{}}}var jo=500,Io=new RegExp(`^${So}([^\\s#\\\\]+)(?:#(?:L([1-9]\\d*)(?:-L([1-9]\\d*))?|symbol:([A-Za-z_$][A-Za-z0-9_$.-]*)))?$`),Eo=/(?:%2e|%2f|%5c|%00)/i,Ro=/^[A-Za-z]:$/;function Li(e){if(e.length>jo||!vt(e))return;let t=Io.exec(e);if(!t)return;let n=t[1];if(!n||Eo.test(n))return;let i=n.split("/");if(i.some((o)=>!o||o==="."||o==="..")||Ro.test(i[0]??""))return;if(t[4]!==void 0)return{href:e,path:n,symbol:t[4]};if(t[2]===void 0)return{href:e,path:n};let r=Number(t[2]),s=t[3]!==void 0?Number(t[3]):void 0;if(!Number.isSafeInteger(r)||s!==void 0&&(!Number.isSafeInteger(s)||s<r))return;return s!==void 0?{href:e,path:n,startLine:r,endLine:s}:{href:e,path:n,startLine:r}}function Pi(e){if(!vt(e)||!/^https?:\/\//i.test(e))return!1;return URL.canParse(e)}function Fn(e){return Yt.test(e)||Vn(e)!==void 0||Pi(e)||Li(e)!==void 0}var To=200,_=x(Z(),Rt("空の文字列は使えません。"),D((e)=>e.trim().length>0)),re=x(_,j("英字始まりの識別子（半角英数字・ハイフン・下線）。"),pe(Ve,"ID は英字で始まる英数字・ハイフン・下線です。")),ul=x(_,j("同一プロジェクト内の spec://ページキー[#ブロック[.項目]] 参照。"),pe(Yt,"spec://ページキー またはブロック・項目を含む spec:// 参照 を指定してください。")),X=x(_,j("spec://ページキー[#ブロック[.項目]]、ref://資料キー[/サブキー][#アンカー]、http(s)://URL、または code://相対パス[#L開始[-L終了]] の参照。"),D(Fn,"spec://・ref://・http(s)://・code:// のいずれかの参照を指定してください。")),Do=V(_),be=x(Do,q(1));function Y(e){return new Set(e).size===e.length}function he(e){return Y(e.map((t)=>t.id))}var Ao=["local","shared"],Ni=x(ie(Ao),j("要素のスコープ（local: グループ内固有 / shared: 複数グループ共通）。")),Ki=x(A({id:re,title:x(_,j("グループの表示名。")),description:v(x(_,j("グループの概要説明。")))}),j("図表内の要素を束ねるグループ定義。"));function Vi(e,t){if(!e)return t.every((i)=>i.group===void 0);if(!he(e))return!1;let n=new Set(e.map((i)=>i.id));return t.every((i)=>!i.group||n.has(i.group))}var Fi={menu_group:v(x(_,j("ページ内目次で同じ見出しの下にまとめるグループ名。")))},Co=v(x(A(Fi),j("目次グループや初期ビューなどの表示制御オプション。"))),le={id:x(re,j("ページ内で一意の不変ブロック ID（リンク先アンカーに使用）。")),title:x(_,j("ブロックの見出し（読者に表示される名称）。")),display:Co};function Qt(e){return{id:le.id,title:le.title,display:v(x(A({...Fi,...e}),j("目次グループや初期ビューなどの表示制御オプション。")))}}var qi={id:re,title:x(_,j("項目の表示名。"))};function Q(e,t=To){return x(V(e),q(1),de(t))}var qn=new Set(["__proto__","prototype","constructor"]);function Jo(e){if(typeof e!=="object"||e===null||Array.isArray(e))return!0;let t=Object.getPrototypeOf(e);if(t!==Object.prototype&&t!==null)return!1;return!Object.getOwnPropertyNames(e).some((n)=>qn.has(n))}var bt=x(Xt(),D(Jo,"予約キー（__proto__・prototype・constructor）は使用できません。"));function Mo(e){if(e===null||typeof e!=="object"||Array.isArray(e))return!1;let t=Object.getPrototypeOf(e);return t===Object.prototype||t===null}function zi(e,t=new Set){if(e===null||typeof e==="boolean"||typeof e==="string")return!0;if(typeof e==="number")return Number.isFinite(e);if(typeof e!=="object"||t.has(e))return!1;if(!Array.isArray(e)&&!Mo(e))return!1;t.add(e);let n=Object.values(e).every((i)=>zi(i,t));return t.delete(e),n}var st=x(Xt(),D((e)=>zi(e),"JSON で表現できる値を指定してください。"));var Bo=Ln([_,x(V(_),q(2,"複数値セルには 2 件以上の値を指定してください（単一値は文字列で記述してください）。"),D(Y,"複数値セル内で値が重複しています。"),D((e)=>e.every((t)=>t!=="*"),'複数値セルには "*" を含められません（全件一致は "*" 単独で記述してください）。'),ne({uniqueItems:!0}))]),Oo=x(be,D(Y,"条件ドメイン内で値が重複しています。"),D((e)=>e.every((t)=>t!=="*"),'条件ドメインに "*" は指定できません。'),ne({uniqueItems:!0})),Lo=A({values:x(V(Bo),q(1),j('各条件列の一致値（単一文字列・"*"・比較述語/範囲・または 2 件以上の列挙配列）。')),outcomes:be,reason:v(_)}),Po=["first","unique","any","collect"],Ui=x(A({...le,type:H("decision_table"),description:v(x(_,j("判定ルールの補足説明。"))),hit_policy:v(x(ie(Po),j("評価ポリシー（first / unique / any / collect）。"))),condition_domains:v(it([x(ce(_,Oo),ge(1),j("条件列ごとの取り得る有限値ドメイン定義。")),bt])),conditions:x(be,j("判定に使う条件列の見出し一覧。")),outcome_columns:v(x(be,j("結果列が複数ある場合の見出し一覧（省略時は結果1列）。"))),rules:x(V(Lo),q(1),j("条件値の組（values）と結果配列（outcomes）のルール一覧。"))}),j("デシジョンテーブル（条件の組み合わせと結果を網羅する判定表）。"),D((e)=>e.rules.every((t)=>t.values.length===e.conditions.length),"判定表の条件数と各ルールの値の数を合わせてください。"),D((e)=>{let t=e.outcome_columns?.length??1;return e.rules.every((n)=>n.outcomes.length===t)},"判定表の結果列数（省略時は 1）と各ルールの outcomes の数を合わせてください。"),D((e)=>{if(!e.condition_domains)return!0;let t=new Set(e.conditions);return Object.keys(e.condition_domains).every((n)=>t.has(n))},"condition_domains のキーには判定表の条件列名を指定してください。"),D((e)=>{if(!e.condition_domains)return!0;let t=/^-?\d+(?:\.\d+)?$/,n=/^(?:(?:<=|>=|<|>|!=)\s*-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\.\.<?-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?)$/,i=/^!=\s*(?:"((?:[^"\\]|\\.)*)"|([A-Za-z_][A-Za-z0-9_.-]*))$/,r=(s,o,a,c)=>{let l=s.trim();if(l==="*"||o.has(l))return!0;if(a&&n.test(l))return!0;if(c&&n.test(l)&&!t.test(l))return!0;let u=i.exec(l);if(u){let d;if(u[1]!==void 0)try{d=JSON.parse(`"${u[1]}"`)}catch{return!1}else d=u[2];return o.has(d)}return!1};for(let s=0;s<e.conditions.length;s+=1){let o=e.condition_domains[e.conditions[s]];if(!o)continue;let a=new Set(o),c=o.every((u)=>t.test(u.trim())),l=o.some((u)=>/^(?:(?:<=|>=|<|>|!=)\s*-?\d+(?:\.\d+)?|-?\d+(?:\.\d+)?\.\.<?-?\d+(?:\.\d+)?)$/.test(u.trim()));for(let u of e.rules){let d=u.values[s];if(d===void 0)continue;if(Array.isArray(d)){if(!d.every((f)=>r(f,a,l,c)))return!1}else if(!r(d,a,l,c))return!1}}return!0},'condition_domains が定義された列には、ドメイン内の値または "*" のみを指定してください。'));function Wi(e){return[e.primary_key,...(e.indexes??[]).flatMap((t)=>t.unique&&!t.where&&t.columns?[t.columns]:[])]}var No=200,Ko=50,Vo=/^[A-Za-z][A-Za-z0-9_]*$/,Tt=x(_,pe(Vo)),en=x(V(Tt),q(1),D(Y)),Fo=x(V(A({name:Tt,type:_,nullable:Be(),default:v(_),check:v(_),enum:v(x(be,D(Y,"列挙値が重複しています。"),ne({uniqueItems:!0}))),ref:v(X),description:v(_)})),q(1),D((e)=>Y(e.map((t)=>t.name)),"カラム名が重複しています。")),qo=["CASCADE","RESTRICT","NO ACTION","SET NULL","SET DEFAULT"],Hi=ie(qo),zo=x(A({name:Tt,description:v(_),columns:v(en),expression:v(_),where:v(_),unique:v(Be())}),D((e)=>Boolean(e.columns)!==Boolean(e.expression),"索引には columns または expression のいずれか一方のみを指定してください。"),ne({oneOf:[{required:["columns"]},{required:["expression"]}]})),Uo=A({name:Tt,group:v(re),scope:v(Ni),description:v(_),columns:Fo,primary_key:en,indexes:v(V(zo)),foreign_keys:v(V(A({columns:en,table:Tt,references:en,on_update:v(Hi),on_delete:v(Hi)})))});function Wo(e){return JSON.stringify([e.columns,e.table,e.references])}function Ho(e,t,n){let i=n.get(e.table);if(!i||e.columns.length!==e.references.length||!e.columns.every((r)=>t.has(r)))return!1;return Wi(i).some((r)=>r.length===e.references.length&&r.every((s)=>e.references.includes(s)))}function Go(e){let t=new Map(e.map((n)=>[n.name,n]));if(t.size!==e.length)return!1;return e.every((n)=>{let i=new Map(n.columns.map((r)=>[r.name,r]));return Y((n.indexes??[]).map((r)=>r.name))&&Y((n.foreign_keys??[]).map(Wo))&&n.primary_key.every((r)=>i.get(r)?.nullable===!1)&&(n.indexes??[]).every((r)=>!r.columns||r.columns.every((s)=>i.has(s)))&&(n.foreign_keys??[]).every((r)=>Ho(r,i,t))})}var Zo=x(A({...Qt({view:v(x(ie(["overview","diagram","tables","ddl","types"]),j("初期表示モード（overview / diagram / tables / ddl / types）。")))}),type:H("data_model"),mode:H("physical"),groups:v(x(Q(Ki,Ko),j("テーブルをドメイン単位でまとめるグループ定義一覧。"))),tables:x(V(Uo),q(1),de(No),j("物理テーブル定義一覧（主キー・索引・外部キーを含む）。"))}),j("物理データモデル（テーブル定義・ER 図・DDL・型定義を生成）。"),D(({tables:e})=>Go(e),"テーブル名、主キー・索引のカラム、外部キーと参照先の一意キーを確認してください。"),D(({groups:e,tables:t})=>Vi(e,t),"グループ ID の重複または未定義グループの参照を確認してください。")),Gi=ie(["0..1","1","0..*","1..*"]),Xo=x(A({...le,type:H("data_model"),mode:H("logical"),entities:x(Q(A({...qi,description:v(_),attributes:v(be),ref:v(X)})),j("概念エンティティ一覧。")),relations:x(V(A({from:re,to:re,title:_,from_count:Gi,to_count:Gi})),j("エンティティ間の関連と多重度。"))}),j("論理 ER 図（概念エンティティと多重度の関連を記述）。"),D((e)=>{let t=new Set(e.entities.map((n)=>n.id));return he(e.entities)&&e.relations.every((n)=>t.has(n.from)&&t.has(n.to))},"エンティティ ID と関連先を確認してください。")),Yi=rt("mode",[Zo,Xo]),Yo=A({schema:x(st,j("ペイロード構造を表す JSON Schema。"),D((e)=>typeof e==="boolean"||e!==null&&typeof e==="object"&&!Array.isArray(e),"JSON Schema はオブジェクトか真偽値で指定してください。"),ne({type:["object","boolean"]})),example:v(x(st,j("JSON 等の具体的なペイロード例。")))}),Qo=/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/,Zi=x(ce(x(_,pe(Qo)),Yo),ge(1)),Xi=A({name:_,type:_,description:v(_),example:v(_)}),ea=["GET","POST","PUT","PATCH","DELETE","HEAD","OPTIONS","TRACE"],ta=["path","query","header","cookie"];function na(e){return JSON.stringify([e.in,e.in==="header"?e.name.toLowerCase():e.name])}function ia(e){let t=[],n=new Set,i=0;while(i<e.length){let r=e[i];if(r==="}")return null;if(r==="{"){let s=e.indexOf("}",i+1);if(s===-1)return null;let o=e.slice(i+1,s);if(!o||/[{}\s/]/.test(o)||n.has(o))return null;n.add(o),t.push(o),i=s+1;continue}i+=1}return t}function ra(e,t){let n=ia(e);if(n===null)return!1;let i=(t??[]).filter((s)=>s.in==="path").map((s)=>s.name);if(n.length!==i.length)return!1;let r=new Set(i);return n.every((s)=>r.has(s))}var sa=/^(?:[1-5][0-9]{2}|default)$/,Qi=x(A({...le,type:H("api_operation"),description:v(x(_,j("API の概要説明。"))),method:x(ie(ea),j("HTTP メソッド。")),path:x(_,Cn("/"),j("スラッシュ始まりのエンドポイントパス（{param} は parameters の in: path と一致させる）。")),authentication:v(x(_,j("必要な認証方式・認可条件。"))),common_response_refs:v(x(Q(X),j("共通エラー・応答定義への参照一覧。"))),parameters:v(x(Q(A({...Xi.entries,in:ie(ta),required:Be()})),j("パス・クエリ・ヘッダー・Cookie パラメータ定義一覧。"),D((e)=>e.every((t)=>t.in!=="path"||t.required)&&Y(e.map(na)),"パラメータが重複しているか、パス引数が必須になっていません。"))),request_body:v(x(A({description:v(_),required:v(Be()),content:Zi}),j("リクエストボディのメディアタイプ別スキーマと例。"))),responses:x(ce(x(Z(),pe(sa)),A({description:_,content:v(Zi),headers:v(Q(Xi)),error_ref:v(X)})),ge(1,"応答を1件以上指定してください。"),j("HTTP ステータスコード（または default）ごとの応答仕様。"))}),j("REST / HTTP API エンドポイント仕様（メソッド・パス・入出力・応答コード）。"),D((e)=>ra(e.path,e.parameters),"path 内の {パラメータ} と parameters（in: path）の定義を過不足なく一致させてください。"));var nr=x(A({...le,type:H("acceptance_criteria"),scenarios:x(V(A({title:_,cases:v(Q(A({id:re,inputs:x(Q(A({name:_,value:st})),D((e)=>Y(e.map((t)=>t.name)),"テスト入力名が重複しています。")),expected:_,requirement_ref:v(X)}))),given:_,when:_,then:_,ref:v(X)})),q(1),D((e)=>he(e.flatMap((t)=>t.cases??[])),"同じ受け入れ条件ブロック内でケース ID が重複しています。"),j("Given / When / Then 形式の受け入れシナリオとテストケース表一覧。"))}),j("受け入れ条件（BDD Given/When/Then シナリオと具体テストケース表）。"));function ir(e,t,n){let i=new Set([...e?[e]:[],...(t??[]).map((a)=>a.to)]);if(i.size===0)return!0;let r=new Map;for(let a of n){let c=r.get(a.from)??[];c.push(a.to),r.set(a.from,c)}let s=new Set(i),o=[...i];while(o.length){let a=o.shift();if(a===void 0)break;for(let c of r.get(a)??[])if(!s.has(c))s.add(c),o.push(c)}return n.every((a)=>s.has(a.from)&&s.has(a.to))}var er=8,oa=50,rr=50,Ee=x(re,D((e)=>!qn.has(e),"予約キー（__proto__・prototype・constructor）は ID として使用できません。")),zn=x(be,D(Y,"前提条件の状態名が重複しています。")),Fe=it([x(ce(Ee,Be()),ge(1)),bt]),sr=A({flags:Fe}),or=x(A({axes:v(it([x(ce(Ee,zn),ge(1)),bt])),flags:v(Fe)}),D((e)=>e.axes!==void 0||e.flags!==void 0,"requires には axes または flags の少なくとも一方を指定してください。"),ne({anyOf:[{required:["axes"]},{required:["flags"]}]})),ot=x(A({states:v(zn),flags:v(Fe)}),D((e)=>e.states!==void 0||e.flags!==void 0,"条件には states または flags の少なくとも一方を指定してください。"),ne({anyOf:[{required:["states"]},{required:["flags"]}]}));function ar(e){return Number(e.forbid!==void 0)+Number(e.precedence!==void 0)+Number(e.eventually!==void 0)+Number(e.irreversible!==void 0)===1}var aa=x(A({id:Ee,description:v(_),forbid:v(ot),precedence:v(A({target:ot,requires:ot})),eventually:v(A({from:ot,target:ot})),irreversible:v(A({when:ot,forbid_after:v(ot)}))}),D((e)=>ar(e),"不変条件には forbid・precedence・eventually・irreversible のいずれか 1 つを指定してください。"),ne({oneOf:[{required:["forbid"]},{required:["precedence"]},{required:["eventually"]},{required:["irreversible"]}]})),at=x(A({axes:v(it([x(ce(Ee,zn),ge(1)),bt])),flags:v(Fe)}),D((e)=>e.axes!==void 0||e.flags!==void 0,"条件には axes または flags の少なくとも一方を指定してください。"),ne({anyOf:[{required:["axes"]},{required:["flags"]}]})),ca=x(A({id:Ee,description:v(_),forbid:v(at),precedence:v(A({target:at,requires:at})),eventually:v(A({from:at,target:at})),irreversible:v(A({when:at,forbid_after:v(at)}))}),D((e)=>ar(e),"不変条件には forbid・precedence・eventually・irreversible のいずれか 1 つを指定してください。"),ne({oneOf:[{required:["forbid"]},{required:["precedence"]},{required:["eventually"]},{required:["irreversible"]}]})),la=A({name:_,description:_,attributes:v(be)}),nn=x(V(Ee),q(1),D(Y,"allowed_roles に重複したロール ID があります。"),ne({uniqueItems:!0})),rn=(e)=>e.decision_outcome===void 0||e.decision_ref!==void 0,ua=x(A({event:_,to:_,guard:v(_),requires:v(sr),set_flags:v(Fe),decision_ref:v(X),decision_outcome:v(_),allowed_roles:v(nn),ref:v(X)}),D((e)=>rn(e),"decision_outcome を指定する場合は decision_ref も指定してください。")),da=x(A({from:_,event:_,to:_,guard:v(_),requires:v(sr),set_flags:v(Fe),decision_ref:v(X),decision_outcome:v(_),allowed_roles:v(nn),ref:v(X)}),D((e)=>rn(e),"decision_outcome を指定する場合は decision_ref も指定してください。")),pa=x(A({event:_,to:_,guard:v(_),requires:v(or),set_flags:v(Fe),sync:v(Ee),decision_ref:v(X),decision_outcome:v(_),allowed_roles:v(nn),ref:v(X)}),D((e)=>rn(e),"decision_outcome を指定する場合は decision_ref も指定してください。")),fa=x(A({from:_,event:_,to:_,guard:v(_),requires:v(or),set_flags:v(Fe),sync:v(Ee),decision_ref:v(X),decision_outcome:v(_),allowed_roles:v(nn),ref:v(X)}),D((e)=>rn(e),"decision_outcome を指定する場合は decision_ref も指定してください。")),ma=A({id:Ee,title:_,default:v(Be()),description:v(_),set_when:v(_),clear_when:v(_),impact:v(_)});function tn(e){return new Set([...e.transitions.flatMap((t)=>[t.from,t.to]),...(e.creation_transitions??[]).map((t)=>t.to)])}function cr(e){let t=tn(e);if(e.initial&&!t.has(e.initial))return!1;if(e.terminal&&!e.terminal.every((n)=>t.has(n)))return!1;if(e.states&&!e.states.every((n)=>t.has(n.name)))return!1;return!0}function lr(e){if(!e.terminal)return!0;let t=new Set(e.terminal);return e.transitions.every((n)=>!t.has(n.from))}function ur(e){let t=new Set((e.flags??[]).map((r)=>r.id)),n=new Map;for(let r of e.axes??[])n.set(r.id,tn(r));let i=(r,s)=>r.every((o)=>{if(o.set_flags){for(let c of Object.keys(o.set_flags))if(!t.has(c))return!1}let a=o.requires;if(!a)return!0;if(a.flags){for(let c of Object.keys(a.flags))if(!t.has(c))return!1}if(a.axes)for(let[c,l]of Object.entries(a.axes)){if(c===s)return!1;let u=n.get(c);if(!u||!l.every((d)=>u.has(d)))return!1}return!0});if(e.axes)return e.axes.every((r)=>i(r.creation_transitions??[],r.id)&&i(r.transitions,r.id));return i(e.creation_transitions??[])&&i(e.transitions??[])}function tr(e){let t=[];if(e.forbid)t.push(e.forbid);if(e.precedence)t.push(e.precedence.target,e.precedence.requires);if(e.eventually)t.push(e.eventually.from,e.eventually.target);if(e.irreversible){if(t.push(e.irreversible.when),e.irreversible.forbid_after)t.push(e.irreversible.forbid_after)}return t}function dr(e){if(!e.invariants?.length)return!0;let t=new Set((e.flags??[]).map((i)=>i.id));if(e.axes){let i=new Map;for(let r of e.axes)i.set(r.id,tn(r));return e.invariants.every((r)=>tr(r).every((s)=>{if(s.flags){for(let o of Object.keys(s.flags))if(!t.has(o))return!1}if(s.axes)for(let[o,a]of Object.entries(s.axes)){let c=i.get(o);if(!c||!a.every((l)=>c.has(l)))return!1}return!0}))}let n=tn({creation_transitions:e.creation_transitions,transitions:e.transitions??[]});return e.invariants.every((i)=>tr(i).every((r)=>{if(r.flags){for(let s of Object.keys(r.flags))if(!t.has(s))return!1}if(r.states){if(!r.states.every((s)=>n.has(s)))return!1}return!0}))}var pr={initial:v(_),terminal:v(x(be,D(Y,"終端状態が重複しています。"))),states:v(x(Q(la),D((e)=>Y(e.map((t)=>t.name)),"状態定義の name が重複しています。")))},fr=v(x(Q(ma,oa),D((e)=>he(e),"フラグ ID が重複しています。"))),mr=Qt({view:v(x(ie(["simulator","diagram","table"]),j("初期表示モード（simulator / diagram / table）。")))}),ga=x(A({id:Ee,title:_,description:v(_),...pr,creation_transitions:v(Q(pa)),transitions:x(V(fa),q(1))}),D((e)=>cr(e),"初期状態・終端状態・状態定義には遷移表または作成遷移に現れる状態名を指定してください。"),D((e)=>lr(e),"終端状態から出ていく遷移は指定できません。"),D(({initial:e,creation_transitions:t,transitions:n})=>ir(e,t,n),"初期状態または作成遷移から到達できない状態が遷移表に含まれています。")),ha=x(A({...mr,type:H("state_transitions"),mode:H("single"),...pr,creation_transitions:v(x(Q(ua),j("エンティティ新規作成時の初期遷移一覧。"))),transitions:x(V(da),q(1),j("状態間の遷移ルール一覧（from / event / to / guard / requires）。")),flags:fr,invariants:v(x(Q(aa,rr),D((e)=>he(e),"不変条件 ID が重複しています。"),j("到達を禁止する状態・フラグ組み合わせの不変条件一覧。")))}),j("単一軸の状態遷移図・シミュレーター（初期/終端状態・作成遷移・補助フラグ）。"),D((e)=>cr(e),"初期状態・終端状態・状態定義には遷移表または作成遷移に現れる状態名を指定してください。"),D((e)=>lr(e),"終端状態から出ていく遷移は指定できません。"),D(({initial:e,creation_transitions:t,transitions:n})=>ir(e,t,n),"初期状態または作成遷移から到達できない状態が遷移表に含まれています。"),D((e)=>ur(e),"遷移の requires に指定したフラグ ID がブロック内の定義と一致しません。"),D((e)=>dr(e),"不変条件の forbid に指定した状態名またはフラグ ID がブロック内の定義と一致しません。")),ya=x(A({...mr,type:H("state_transitions"),mode:H("multi"),axes:x(V(ga),q(2,"axes には 2 件以上の状態軸を指定してください。"),de(er,`axes は最大 ${er} 件まで指定できます。`),j("連動して変化する 2〜8 件の独立状態軸定義一覧。"),D((e)=>he(e),"状態軸 ID が重複しています。")),flags:fr,invariants:v(x(Q(ca,rr),D((e)=>he(e),"不変条件 ID が重複しています。"),j("到達を禁止する軸・フラグ組み合わせの不変条件一覧。")))}),j("複数軸の状態遷移図・シミュレーター（軸間の前提条件 requires・補助フラグ対応）。"),D((e)=>!e.flags||Y([...e.axes.map((t)=>t.id),...e.flags.map((t)=>t.id)]),"軸 ID とフラグ ID はブロック内で重複しないように指定してください。"),D((e)=>ur(e),"遷移の requires に指定した軸 ID・状態名・フラグ ID がブロック内の定義と一致しません（自軸参照や未定義参照はできません）。"),D((e)=>dr(e),"不変条件の forbid に指定した軸 ID・状態名・フラグ ID がブロック内の定義と一致しません。")),gr=rt("mode",[ha,ya]);var ka=20,va=100,ba=ie(["allow","conditional","deny"]),hr=x(A({...le,type:H("permission_matrix"),roles:x(Q(A({id:re,title:_,description:v(_)}),ka),j("権限を評価するロール一覧。")),actions:x(Q(x(A({resource:v(_),action:_,permissions:x(ce(re,ba),ge(1,"ロールごとの権限を1件以上指定してください。")),condition:v(_),role_conditions:v(x(ce(re,_),ge(1))),ref:v(X)}),ne({if:{properties:{permissions:{not:{additionalProperties:{not:{const:"conditional"}}}}},required:["permissions"]},then:{anyOf:[{required:["condition"]},{required:["role_conditions"]}]}})),va),j("操作ごとのロール別権限（allow / conditional / deny）と条件。"))}),j("ロール×操作の権限マトリクス（条件付き許可の条件記述に対応）。"),D(({roles:e})=>he(e),"ロール ID が重複しています。"),D(({roles:e,actions:t})=>{let n=new Set(e.map((i)=>i.id));return t.every((i)=>{let r=Object.keys(i.permissions);return r.length===n.size&&r.every((s)=>n.has(s))})},"各操作の permissions には、このブロックで定義したすべてのロール ID を過不足なく指定してください。"),D(({roles:e,actions:t})=>{let n=new Set(e.map((i)=>i.id));return t.every((i)=>!i.role_conditions||Object.keys(i.role_conditions).every((r)=>n.has(r)&&Object.hasOwn(i.permissions,r)&&i.permissions[r]==="conditional"))},"role_conditions のキーには permissions が conditional のロール ID のみを指定してください。"),D(({actions:e})=>e.every((t)=>Object.entries(t.permissions).every(([n,i])=>i!=="conditional"||Boolean(t.condition)||Boolean(t.role_conditions&&Object.hasOwn(t.role_conditions,n)))),"権限に conditional を含む操作には condition または該当ロールの role_conditions を指定してください。"));var yr=64,kr=x(Z(),nt(),Rt("括りキーを入力してください。"),de(yr,`括りキーは${yr}文字以内で指定してください。`),pe(Ve,"括りキーは英字で始まる英数字・ハイフン・下線で指定してください。"));var Un=["draft","proposed","active","on_hold","deprecated","rejected"];var $l=new Set(Un);var vr=100,br=x(Z(),nt(),q(1,"source_commit には空でない文字列または null を指定してください。"),de(vr,`source_commit は${vr}文字以内で指定してください。`),D(vt,"source_commit に制御文字は使用できません。"));var xr=100,_r="spec",sn=1,on={type:{form:"symbol",default:_r},group_key:{form:"symbol",default:null},parent_key:{form:"symbol",default:null},sort_order:{form:"number",default:0},doc_status:{form:"symbol",default:null},source_commit:{form:"string",default:null},description:{form:"string"},lang:{form:"string"}},Wn=Object.keys(on);var an=1e6;var xa=["type",...Object.keys(le)],Sr=/^x-[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)*$/;function ct(e){return typeof e==="string"&&Sr.test(e)}var wr=x(ce(Z(),st),j("拡張ブロックの属性（検証しない任意の JSON 値）。")),_a=A({kind:x(Z(),pe(/^[A-Za-z_][A-Za-z0-9_-]*$/),j("セクションの種類（[kind ...] の kind）。")),id:v(x(Z(),pe(/^[A-Za-z][A-Za-z0-9_-]*(?:\.[A-Za-z][A-Za-z0-9_-]*)*$/))),key:v(Z()),title:v(_),properties:v(wr)}),Hn=x(A({type:x(Mn(ct,"拡張ブロックの type は x- で始まる小文字の名前（例: x-acme.gantt）にしてください。"),j("拡張ブロックの種別（x- 接頭辞、ドット区切りで名前空間を付けられる）。")),id:le.id,title:le.title,properties:v(wr),sections:v(x(V(_a),j("拡張ブロックの子セクション（記載順）。")))}),j("標準 40 種以外の拡張ブロック。内容は検証せず保持し、レンダラーは汎用表示する。"));function Dt(e){return ct(e.type)}var $r=/^[A-Za-z]{2,3}(?:-[A-Za-z]{4})?(?:-(?:[A-Za-z]{2}|[0-9]{3}))?(?:-(?:[A-Za-z0-9]{5,8}|[0-9][A-Za-z0-9]{3}))*$/,jr={version:x(H(sn),j("仕様スキーマのバージョン（1 固定）。")),spec_key:x(re,j("プロジェクト内でページを一意に識別するキー（spec:// 参照に使用）。")),type:v(x(Z(),nt(),q(1),de(xr),j("ページ種別（通常は spec、共通用語集は glossary、プロジェクト憲法は constitution、その他任意種別）。"))),group_key:v(x(yt(kr),j("プロジェクトに登録済みの書類の括りキー（未分類へ戻す場合は null）。"))),parent_key:v(x(yt(re),j("親ページの spec_key（ルートへ戻す場合は null）。"))),sort_order:v(x(On(),An(),j("同じ親配下での並び順（整数、昇順）。"))),doc_status:v(x(yt(ie(Un)),j("仕様書のライフサイクル状態（draft / proposed / active / on_hold / deprecated / rejected、解除は null）。"))),source_commit:v(x(yt(br),j("仕様の基準となるコードのコミット SHA またはタグ（最大100文字、解除は null）。"))),title:x(_,j("ページのタイトル。")),description:v(x(_,j("ページ冒頭に表示する概要説明。"))),lang:v(x(Z(),de(35,"lang は35文字以内で指定してください。"),pe($r,"lang には BCP 47 の言語タグ（例: ja、en、zh-Hant-TW）を指定してください。"),j("本文の自然言語（BCP 47 言語タグ）。表示時の言語指定に使う。")))};var Gn=rt("type",[Ui,nr,gr,hr,Qi,Yi]),Sa=Bn((e)=>e!==null&&typeof e==="object"&&ct(e.type)?Hn:Gn);var Zn={...jr,blocks:x(V(Sa),q(1),j("ページを構成する本文ブロック一覧（標準 6 種と x- 拡張ブロック・BlockPack ブロック）。"),D((e)=>he(e),"ブロック ID が重複しています。"))},Vl=x(A({...Zn,blocks:x(V(Gn),q(1),j("ページを構成する本文ブロック一覧（標準 6 種と x- 拡張ブロック）。"))}),Zt("Jiku 仕様スキーマ (v2)"),j("Jiku の仕様書1ページを定義するスキーマ（version: 1、4 Core Behavior + 2 Official Contracts ブロックと x- 拡張ブロック）。")),cn=x(A(Zn),Zt("Jiku 仕様スキーマ (v2)"),j("Jiku の仕様書1ページを定義するスキーマ（version: 1、4 Core Behavior + 2 Official Contracts ブロックと x- 拡張ブロック）。"));function Re(e){let t=e;while(t)if(t.pipe&&t.pipe.length>0)t=t.pipe[0];else if(t.wrapped)t=t.wrapped;else break;return t}function At(e,t){let n=Re(e);if(!n)return;if(n.entries?.[t])return Re(n.entries[t])?.literal;if(n.type==="variant"&&n.options?.[0])return At(n.options[0],t);return}function Ir(e,t){if(e.type!=="variant"||!e.key||!e.options)return e;if(!t||typeof t!=="object")return;let n=t[e.key];if(n===void 0)return;for(let i of e.options)if(At(i,e.key)===n)return Re(i);return}function wa(e,t,n){let i=(a)=>{if(a.type!=="intersect"||!a.options?.length)return;let c={};for(let l of a.options){let u=Re(l);if(u?.entries)Object.assign(c,u.entries)}return Object.keys(c).length>0?c:void 0},r=Re(e),s=t;for(let a of n){if(!r)return{};while(r?.type==="lazy"&&r.getter)r=Re(r.getter(s));while(r?.type==="variant"){let c=Ir(r,s);if(!c){let l=(r.options??[]).map((u)=>At(u,r?.key??"")).filter((u)=>typeof u==="string");return{variantKey:r.key,variantLiterals:l}}r=c}if(typeof a==="number")r=Re(r?.item),s=Array.isArray(s)?s[a]:void 0;else{let c=r?.entries??(r?i(r):void 0);if(c&&Object.hasOwn(c,a))r=Re(c[a]);else if(r?.type==="record"&&r.value)r=Re(r.value);else r=void 0;s=s&&typeof s==="object"&&Object.hasOwn(s,a)?s[a]:void 0}}while(r?.type==="lazy"&&r.getter)r=Re(r.getter(s));while(r?.type==="variant"){let a=Ir(r,s);if(!a){let c=(r.options??[]).map((l)=>At(l,r?.key??"")).filter((l)=>typeof l==="string");return{variantKey:r.key,variantLiterals:c}}r=a}let o=r?.entries??(r?i(r):void 0);return o?{entries:o}:{}}function $a(e,t){if(!e||typeof e!=="object")return null;let n=e.blocks;if(!Array.isArray(n))return null;let i=n[t];if(!i||typeof i!=="object")return null;let r=i.type;if(typeof r!=="string")return null;return(Gn.options??[]).some((a)=>At(a,"type")===r)?r:null}function Xn(e,t,n=cn){let i=new Set,r=e.map((o)=>{let a=Gt(o)??"document",c=(o.path??[]).map((u)=>u.key).filter((u)=>typeof u==="string"||typeof u==="number");if(c[0]==="blocks"&&typeof c[1]==="number"){let u=$a(t,c[1]);if(u)i.add(u)}let l="";if(c.length>0&&(o.expected==="never"||o.received==="undefined"||o.type==="strict_object"||o.type==="variant")){let u=c.slice(0,-1),d=wa(n,t,u);if(d.entries){let f=Object.keys(d.entries);if(f.length>0&&f.length<=20)l=`（許可キー: ${f.join(", ")}）`}else if(d.variantKey&&d.variantLiterals?.length)l=`（${d.variantKey} は ${d.variantLiterals.map((f)=>`"${f}"`).join(" | ")} のいずれかを指定）`}return{path:a,message:`${o.message}${l}`}}),s=i.size>0?`ヒント: ブロック定義の詳細は spec/blocks.md または filterDocumentJsonSchema([${[...i].map((o)=>`"${o}"`).join(", ")}]) で確認できます。`:void 0;return{entries:r,hintLine:s}}var Fl=A({...Zn,type:v(Z())});var ja=[{type:"decision_table",pack:"core",loweringCategory:"diagram_matrix",statements:["property","pipe_row","pipe_sep"],elementMerge:"all"},{type:"acceptance_criteria",pack:"core",loweringCategory:"nested_map",statements:["property"],elementMerge:"all",orderedProperties:[{sectionKind:"case",prefix:"input"}]},{type:"state_transitions",pack:"core",loweringCategory:"diagram_matrix",discriminator:"mode",variants:["single","multi"],statements:["property","edge"],elementMerge:"all"},{type:"permission_matrix",pack:"core",loweringCategory:"diagram_matrix",statements:["property"],elementMerge:"all"},{type:"api_operation",pack:"contracts",loweringCategory:"nested_map",statements:["property"],elementMerge:"all"},{type:"data_model",pack:"contracts",loweringCategory:"diagram_matrix",discriminator:"mode",variants:["physical","logical"],statements:["property","edge","pipe_row","pipe_sep"],elementMerge:"all"}],lt=new Map(ja.map((e)=>[e.type,e]));function Tr(e=!1,t){return{diagnostics:[],tbdItems:[],references:[],spanMap:new Map,allowTbd:e,...t?{currentSpecKey:t}:{}}}function O(e,t,n){if(n&&!e.spanMap.has(t))e.spanMap.set(t,n)}function R(e,t,n,i,r){e.diagnostics.push({code:t,severity:"error",message:n,path:i,...r?{span:r}:{}})}function Er(e){let t=e[0];if(!t)return!1;if(!(t>="A"&&t<="Z"||t>="a"&&t<="z"||t==="_"))return!1;for(let i=0;i<e.length;i+=1){let r=e[i]??"";if(r<=" "||r===""||r===","||r==="]"||r==="}"||r===")"||r==="{"||r==="|"||r==='"'||r==="'")return!1}return!0}function Ia(e,t=!1,n){if(e.startsWith("#"))return n?`spec://${n}${e}`:`spec://${e}`;if(e.startsWith("asset:"))return t?e.slice(6):e;if(e.startsWith("code:"))return`code://${e.slice(5)}`;if(/^https?:\/\//i.test(e))return e;if(e.startsWith("spec://"))return e;return`spec://${e}`}function fe(e){if(e.startsWith("spec://")){let t=e.slice(7);if(Er(t)&&!t.startsWith("asset:")&&!t.startsWith("code:")&&!/^https?:\/\//i.test(t)&&!t.startsWith("spec://"))return{kind:"ref",value:t};return{kind:"string",value:e}}if(e.startsWith("code://")){let t=`code:${e.slice(7)}`;if(Er(t))return{kind:"ref",value:t};return{kind:"string",value:e}}return{kind:"string",value:e}}var Ea=/^[A-Za-z_][A-Za-z0-9_-]*(?:\.[A-Za-z_][A-Za-z0-9_-]*)*$/,Ra=new Set(["true","false","null"]),Rr=64;function Te(e,t){return e?`${e}.${t}`:t}function N(e){if(Ea.test(e)&&!Ra.has(e))return{kind:"symbol",value:e};return{kind:"string",value:e}}function J(e,t){if(t?.raw||e.includes(`
`))return{kind:"string",value:e,raw:!0,...t?.lang?{lang:t.lang}:{}};return{kind:"string",value:e}}function ye(e){if(e===null)return{kind:"null"};if(typeof e==="boolean")return{kind:"boolean",value:e};if(typeof e==="number")return{kind:"number",value:e};if(typeof e==="string")return e.includes(`
`)?{kind:"string",value:e,raw:!0}:{kind:"string",value:e};if(Array.isArray(e))return{kind:"list",items:e.map(ye)};if(typeof e==="object")return{kind:"object",entries:Object.entries(e).map(([n,i])=>({key:[n],value:ye(i)}))};return{kind:"string",value:String(e)}}function Yn(e,t,n){Object.defineProperty(e,t,{value:n,writable:!0,enumerable:!0,configurable:!0})}function ze(e,t,n,i,r,s){for(let o of Object.keys(t)){if(s?.has(o)){R(n,"JIKU_CONFLICTING_ATTR",`属性 ${o} は文の構造で既に指定されているため重複指定できません。`,Te(i,o),r);continue}Yn(e,o,t[o])}}function qe(e,t,n,i,r,s){let o=e;for(let c=0;c<t.length-1;c+=1){let l=t[c];if(l===void 0)continue;let u=Object.hasOwn(o,l)?o[l]:void 0;if(u===void 0){let d={};Yn(o,l,d),o=d}else if(typeof u==="object"&&u!==null&&!Array.isArray(u))o=u;else{R(i,"JIKU_PATH_CONFLICT",`属性パス ${t.join(".")} が既存のスカラー値と衝突しています。`,Te(r,t.join(".")),s);return}}let a=t[t.length-1];if(a===void 0)return;if(Object.hasOwn(o,a)){R(i,"JIKU_DUPLICATE_KEY",`属性 ${t.join(".")} が重複して指定されています。`,Te(r,t.join(".")),s);return}Yn(o,a,n)}var ln=new Set(["asset"]);function se(e,t,n,i,r=0){if(O(t,n,e.span),r>Rr)return R(t,"JIKU_MAX_DEPTH",`値のネストが上限（${Rr}階層）を超えています。`,n,e.span),null;switch(e.kind){case"string":return e.value;case"number":return e.value;case"boolean":return e.value;case"null":return null;case"symbol":return e.value;case"predicate":case"range":return Ut(e,{inline:!0});case"ref":{let s=Ia(e.value,i?.asAsset??!1,t.currentSpecKey);return t.references.push({path:n,raw:`&${e.value}`,resolved:s,...e.span?{span:e.span}:{}}),s}case"tbd":return Ta(e,t,n);case"list":case"tuple":{let s=[];for(let[o,a]of e.items.entries()){let c=se(a,t,Te(n,String(o)),i,r+1);if(c!==oe)s.push(c)}return s}case"object":{let s={};for(let o of e.entries){let a=Te(n,o.key.join(".")),c=o.key[o.key.length-1]??"",l=se(o.value,t,a,{asAsset:ln.has(c)},r+1);if(l!==oe)qe(s,o.key,l,t,n,o.span)}return s}}}var oe=Symbol("JIKU_TBD");function Ta(e,t,n){if(t.tbdItems.push({path:n,...e.note!==void 0?{note:e.note}:{},...e.span?{span:e.span}:{}}),!t.allowTbd){let i=e.note?`（${e.note}）`:"";R(t,"JIKU_UNRESOLVED_TBD",`未決項目（?）が残っています${i}。確定した値を指定してください。`,n,e.span)}return oe}function Ct(e,t,n,i){let r=e[t];if(r===void 0)return[];if(Array.isArray(r))return r;let s=Te(i,t);return R(n,"JIKU_INVALID_TYPE",`${t} には配列を指定してください。`,s,n.spanMap.get(s)),[]}function Dr(e,t,n,i){let r=e[t];if(r===void 0)return{};if(r!==null&&typeof r==="object"&&!Array.isArray(r))return r;let s=Te(i,t);return R(n,"JIKU_INVALID_TYPE",`${t} にはオブジェクトを指定してください。`,s,n.spanMap.get(s)),{}}function z(e,t,n,i){let r=[],s=Ct(e,t,n,i);for(let[o,a]of s.entries())if(typeof a==="object"&&a!==null&&!Array.isArray(a))r.push(a);else{let c=`${i}.${t}.${o}`;R(n,"JIKU_INVALID_TYPE",`${t} の要素にはオブジェクトを指定してください。`,c,n.spanMap.get(c)??n.spanMap.get(`${i}.${t}`))}return r}function P(e,t,n,i,r,s){if(t)for(let o of t.entries){let a=Te(r,o.key.join(".")),c=o.key[o.key.length-1]??"";O(i,a,o.span);let l=se(o.value,i,a,{asAsset:ln.has(c)});if(l!==oe)qe(e,o.key,l,i,r,o.span)}for(let o of n)if(o.kind==="property"){let a=Te(r,o.key.join(".")),c=o.key[o.key.length-1]??"";O(i,a,o.span);let l=se(o.value,i,a,{asAsset:ln.has(c)});if(l!==oe)qe(e,o.key,l,i,r,o.span)}else if(!s?.ignoreStatements&&!s?.allowedKinds?.has(o.kind))R(i,"JIKU_UNEXPECTED_STATEMENT",`この場所では ${o.kind} 文を使用できません。`,r||"document",o.span)}function C(e,t){return{kind:"property",key:Array.isArray(e)?e:[e],value:t}}function M(e,t){return{key:Array.isArray(e)?e:[e],value:t}}function je(e,t,n,i){let r={id:e.id,type:e.type,title:e.title};return O(t,n,e.span),O(t,`${n}.id`,e.span),O(t,`${n}.type`,e.span),O(t,`${n}.title`,e.span),P(r,e.attrs,e.statements,t,n,{allowedKinds:i}),r}function Da(e,t){if(!e)return;for(let[n,i]of Object.entries(e)){if(i===void 0)continue;if(typeof i==="string")t.push(C(["display",n],n==="menu_group"?J(i):N(i)));else t.push(C(["display",n],ye(i)))}}function De(e,t=[],n=[]){let i=[];return Da(e.display,i),i.push(...t),{type:e.type,id:e.id,title:e.title,statements:i,sections:n}}function Ue(e,t,n){let i={};if(!e)return i;for(let r of e.entries){let s=Te(n,r.key.join(".")),o=r.key[r.key.length-1]??"",a=se(r.value,t,s,{asAsset:ln.has(o)});if(a!==oe)qe(i,r.key,a,t,n,r.span)}return i}function ke(e){return e.length>0?{kind:"object",entries:e}:void 0}var We={id:"id",title:"title"};function ee(e,t,n,i){let r={};O(n,i,e.span);for(let s of["id","key","title"]){let o=e[s];if(o===void 0)continue;let a=t[s];if(a===void 0)R(n,"JIKU_UNEXPECTED_SECTION",`[${e.kind}] の見出しに ${s} は指定できません。`,i,e.span);else qe(r,[a],o,n,i,e.span)}return r}function un(e,t,n){let i=`${n}.${e.kind}`;if(e.id!==void 0||e.key!==void 0||e.title!==void 0)R(t,"JIKU_UNEXPECTED_SECTION",`[${e.kind}] に ID・キー・タイトルは指定できません。`,i,e.span);if(e.attrs?.entries.length)R(t,"JIKU_UNEXPECTED_SECTION",`[${e.kind}] の見出しには属性を指定できません。属性は個々のエッジに指定してください。`,i,e.attrs.span??e.span),Ue(e.attrs,t,i)}function Ar(e,t,n){if(e.op==="->")return!0;return R(t,"JIKU_UNEXPECTED_STATEMENT","このブロックでは無向エッジ（--）は使用できません。有向エッジ（->）を指定してください。",n,e.span),!1}function Aa(e){return e!==null&&typeof e==="object"&&!Array.isArray(e)}function Jr(e,t,n){O(t,n,e.span);let i={type:e.type,id:e.id,title:e.title};if(P(i,e.attrs,e.statements,t,n),e.sections.length>0){let r=[];for(let[s,o]of e.sections.entries()){let a=`${n}.sections.${s}`;if(o.kind===void 0){R(t,"JIKU_UNEXPECTED_SECTION",`${e.type} ブロックのセクションには種類を指定してください。`,a,o.span);continue}let c={kind:o.kind,...o.id!==void 0?{id:o.id}:{},...o.key!==void 0?{key:o.key}:{},...o.title!==void 0?{title:o.title}:{}};P(c,o.attrs,o.statements,t,a),O(t,a,o.span),r.push(c)}i.sections=r}return i}function Ca(e){return Array.isArray(e)&&e.every((t)=>Aa(t)&&typeof t.kind==="string")}function Mr(e){let t=String(e.type??""),n=String(e.id??""),i=String(e.title??""),r=[],s=[];for(let[o,a]of Object.entries(e)){if(o==="type"||o==="id"||o==="title")continue;if(a===void 0)continue;if(o==="sections"&&Ca(a)){for(let c of a){let l=[];for(let[u,d]of Object.entries(c)){if(u==="kind"||u==="id"||u==="key"||u==="title"||d===void 0)continue;l.push(C([u],ye(d)))}s.push({kind:String(c.kind),...typeof c.id==="string"?{id:c.id}:{},...typeof c.key==="string"?{key:c.key}:{},...typeof c.title==="string"?{title:c.title}:{},statements:l})}continue}r.push(C([o],ye(a)))}return{type:t,id:n,title:i,statements:r,sections:s}}function Cr(e,t){let n=t;while(n.length>0){let i=e.get(n);if(i)return i;let r=n.lastIndexOf(".");if(r<0)break;n=n.slice(0,r)}return e.get("document")}function dn(e,t,n){let i=[],r=t;if(e.schema){let o=kt(e.schema,t);if(!o.success){for(let a of o.issues){let c=Gt(a),l=c?`${n.basePath}.${c}`:n.basePath,u=Cr(n.spanMap,l);i.push({code:"JIKU_SCHEMA_INVALID",severity:"error",message:a.message,path:l,...u?{span:u}:{}})}return{valid:!1,value:t,diagnostics:i}}r=o.output}if(e.validate){let o=e.validate(r,{specKey:n.specKey,blockIndex:n.blockIndex});for(let a of o){let c=a.path?a.path.startsWith(n.basePath)?a.path:`${n.basePath}.${a.path}`:n.basePath,l=a.span??Cr(n.spanMap,c);i.push({code:a.code??"JIKU_EXTENSION_INVALID",severity:a.severity??"error",message:a.message,path:c,...l?{span:l}:{}})}}return{valid:!i.some((o)=>o.severity==="error"),value:r,diagnostics:i}}var ut=["name","type","nullable","description"],Ja=new Set(ut),Ma=new Set(["from","to","title"]);function Ba(e,t,n,i){let r=[],s=[];for(let[u,d]of e.entries())if(d.kind==="pipe_sep")s.push(u);if(s.length>1)return R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE","[table] 内にパイプ区切り行（| --- | ... |）を複数記述できません。",`${n}.columns`,e[s[1]]?.span??i),r;let o=s[0];if(o===void 0){let u=e.find((d)=>d.kind==="pipe_row");return R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE",u?"[table] のカラム見出し行の直後に区切り行（| --- | --- | --- | --- |）を記述してください。":'[table] にはカラム表の見出し行（| "name" | "type" | "nullable" | "description" |）と区切り行を記述してください。',`${n}.columns`,u?.span??i),r}let a=e[o];if(a.rightCount!==void 0||a.leftCount!==ut.length)R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE","[table] のカラム表の区切り行は | --- | --- | --- | --- |（4 列・=> なし）にしてください。",`${n}.columns`,a.span);let c=e.slice(0,o).filter((u)=>u.kind==="pipe_row"),l=c[0];if(!l)return R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE",'[table] の区切り行の前に見出し行 | "name" | "type" | "nullable" | "description" | を記述してください。',`${n}.columns`,a.span),r;if(c.length>1)R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE","[table] の区切り行の前に記述できる見出し行は 1 行のみです。",`${n}.columns`,c.at(-1)?.span);if(l.outcomes!==void 0||l.attrs!==void 0)R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE","[table] のカラム表の見出し行では => や末尾属性 { ... } を使用できません。",`${n}.columns`,l.attrs?.span??l.span);else{let u=l.cells.map((f,k)=>se(f,t,`${n}.columns.header.${k}`));if(!(u.length===ut.length&&ut.every((f,k)=>u[k]===f)))R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE",'[table] のカラム表の見出しは | "name" | "type" | "nullable" | "description" | にしてください。',`${n}.columns`,l.span)}for(let u of e.slice(o+1)){if(u.kind!=="pipe_row")continue;let d=`${n}.columns.${r.length}`;if(O(t,d,u.span),u.outcomes!==void 0){R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE","[table] のカラム行では => を使用できません。",d,u.span);continue}if(u.cells.length!==ut.length){R(t,"JIKU_DATA_MODEL_COLUMNS_TABLE",`[table] のカラム行は 4 列（name / type / nullable / description）にしてください（現在 ${u.cells.length} 列）。`,d,u.span);continue}let f={},k=se(u.cells[0],t,`${d}.name`);if(k!==oe)f.name=k;let m=se(u.cells[1],t,`${d}.type`);if(m!==oe)f.type=m;let p=se(u.cells[2],t,`${d}.nullable`);if(p!==oe)f.nullable=p;let y=se(u.cells[3],t,`${d}.description`);if(y!==oe&&y!==null)f.description=y;let h=Ue(u.attrs,t,d);ze(f,h,t,d,u.attrs?.span??u.span,Ja),r.push(f)}return r}function Qn(e,t,n){if(O(t,n,e.span),e.op!=="--")return R(t,"JIKU_UNEXPECTED_STATEMENT",'論理 ER の関連では無向エッジ演算子 -- を使用してください（例: tenant -- order : "所有する" { from_count = "1", to_count = "0..*" }）。',n,e.span),null;if(e.from.kind!=="node"||e.to.kind!=="node"||e.label===void 0)return R(t,"JIKU_DATA_MODEL_RELATION_EDGE",'論理 ER の関連ではエンティティ ID 同士を -- で結び、: "関連名" を指定してください。',n,e.span),null;let i=Ue(e.attrs,t,n),r={from:e.from.value,to:e.to.value,title:e.label};return ze(r,i,t,n,e.attrs?.span??e.span,Ma),r}function Br(e,t,n){let r=je(e,t,n,new Set(["edge"])),s=z(r,"groups",t,n),o=z(r,"tables",t,n),a=z(r,"entities",t,n),c=z(r,"relations",t,n),l=[],u=[],d=[],f=[],k;for(let y of e.statements)if(y.kind==="edge"){u.push({label:"論理関連文（--）",span:y.span});let h=Qn(y,t,`${n}.relations.${c.length}`);if(h)c.push(h)}let m=new Set(["pipe_row","pipe_sep"]),p=new Set(["edge"]);for(let y of e.sections){let h=y.kind??"";if(h!=="table"&&h!=="index"&&h!=="fk")k=void 0;if(h==="group"){l.push({label:"[group]",span:y.span});let g=`${n}.groups.${s.length}`,b=ee(y,We,t,g);P(b,y.attrs,y.statements,t,g),s.push(b)}else if(h==="table"){l.push({label:"[table]",span:y.span});let g=`${n}.tables.${o.length}`,b=ee(y,{id:"name",key:"name",title:"description"},t,g);if(P(b,y.attrs,y.statements,t,g,{allowedKinds:m}),b.columns!==void 0)R(t,"JIKU_DATA_MODEL_COLUMNS_PROPERTY",'[table] の columns はプロパティではなくパイプ表（| "name" | "type" | "nullable" | "description" |）で記述してください。',`${g}.columns`,t.spanMap.get(`${g}.columns`)??y.span),delete b.columns;b.columns=Ba(y.statements,t,g,y.span),o.push(b),k={table:b,path:g}}else if(h==="index"){if(l.push({label:"[index]",span:y.span}),!k){d.push(y.span);continue}let g=z(k.table,"indexes",t,k.path),b=`${k.path}.indexes.${g.length}`,T=ee(y,{id:"name",key:"name",title:"description"},t,b);P(T,y.attrs,y.statements,t,b),g.push(T),k.table.indexes=g}else if(h==="fk"){if(l.push({label:"[fk]",span:y.span}),!k){f.push(y.span);continue}let g=z(k.table,"foreign_keys",t,k.path),b=`${k.path}.foreign_keys.${g.length}`,T={};if(y.id||y.key!==void 0||y.title!==void 0)R(t,"JIKU_UNEXPECTED_SECTION","[fk] には ID・キー・タイトルを指定できません（[fk] { columns = [...], table = ..., references = [...] } で記述してください）。",b,y.span);O(t,b,y.span),P(T,y.attrs,y.statements,t,b),g.push(T),k.table.foreign_keys=g}else if(h==="entity"){u.push({label:"[entity]",span:y.span});let g=`${n}.entities.${a.length}`,b=ee(y,We,t,g);P(b,y.attrs,y.statements,t,g,{allowedKinds:p});for(let T of y.statements)if(T.kind==="edge"){let B=Qn(T,t,`${n}.relations.${c.length}`);if(B)c.push(B)}a.push(b)}else if(h==="relations"){un(y,t,n),u.push({label:"[relations]",span:y.span});for(let g of y.statements)if(g.kind==="edge"){let b=Qn(g,t,`${n}.relations.${c.length}`);if(b)c.push(b)}else R(t,"JIKU_UNEXPECTED_STATEMENT",'[relations] 内では無向エッジ文（a -- b : "関連名" { from_count = "1", to_count = "0..*" }）のみ記述できます。',n,g.span)}else R(t,"JIKU_UNKNOWN_SECTION",`data_model ブロックでは未対応のセクション [${h}] です。`,n,y.span)}if(r.mode===void 0)r.mode=(a.length>0||c.length>0)&&o.length===0&&s.length===0?"logical":"physical";if(r.mode==="logical"){for(let y of l)R(t,"JIKU_MODE_MISMATCH",`mode = logical では ${y.label} を使用できません（mode = physical を指定してください）。`,n,y.span);r.entities=a,r.relations=c}else if(r.mode==="physical"){for(let y of d)R(t,"JIKU_ORPHAN_INDEX","[index] は [table #name] の後ろに記述してください。",n,y);for(let y of f)R(t,"JIKU_ORPHAN_FK","[fk] は [table #name] の後ろに記述してください。",n,y);for(let y of u)R(t,"JIKU_MODE_MISMATCH",`mode = physical では ${y.label} を使用できません（mode = logical を指定してください）。`,n,y.span);if(s.length>0)r.groups=s;r.tables=o}return r}function Or(e){let t=[C("mode",N(e.mode))],n=[];if(e.mode==="physical"){if(e.groups)for(let i of e.groups){let r=ke(i.description!==void 0?[M("description",J(i.description))]:[]);n.push({kind:"group",id:i.id,title:i.title,...r?{attrs:r}:{},statements:[]})}for(let i of e.tables){let r=[];if(i.group!==void 0)r.push(M("group",N(i.group)));if(i.scope!==void 0)r.push(M("scope",N(i.scope)));let s=ke(r),o=[];if(i.description!==void 0)o.push(C("description",J(i.description)));o.push(C("primary_key",{kind:"list",items:i.primary_key.map(N)}));for(let a of["indexes","foreign_keys"])if(i[a]?.length===0)o.push(C(a,{kind:"list",items:[]}));o.push({kind:"pipe_row",cells:ut.map((a)=>J(a))}),o.push({kind:"pipe_sep",leftCount:ut.length});for(let a of i.columns){let c=[];if(a.default!==void 0)c.push(M("default",J(a.default)));if(a.check!==void 0)c.push(M("check",J(a.check)));if(a.enum)c.push(M("enum",{kind:"list",items:a.enum.map((u)=>J(u))}));if(a.ref!==void 0)c.push(M("ref",fe(a.ref)));let l=ke(c);o.push({kind:"pipe_row",cells:[N(a.name),N(a.type),{kind:"boolean",value:a.nullable},a.description!==void 0?J(a.description):{kind:"null"}],...l?{attrs:l}:{}})}if(n.push({kind:"table",...Ye(i.name)?{id:i.name}:{key:i.name},...s?{attrs:s}:{},statements:o}),i.indexes)for(let a of i.indexes){let c=[];if(a.columns)c.push(M("columns",{kind:"list",items:a.columns.map(N)}));if(a.expression!==void 0)c.push(M("expression",J(a.expression)));if(a.unique!==void 0)c.push(M("unique",{kind:"boolean",value:a.unique}));if(a.where!==void 0)c.push(M("where",J(a.where)));if(a.description!==void 0)c.push(M("description",J(a.description)));let l=ke(c);n.push({kind:"index",...Ye(a.name)?{id:a.name}:{key:a.name},...l?{attrs:l}:{},statements:[]})}if(i.foreign_keys)for(let a of i.foreign_keys){let c=[M("columns",{kind:"list",items:a.columns.map(N)}),M("table",N(a.table)),M("references",{kind:"list",items:a.references.map(N)})];if(a.on_delete!==void 0)c.push(M("on_delete",N(a.on_delete)));if(a.on_update!==void 0)c.push(M("on_update",N(a.on_update)));n.push({kind:"fk",attrs:{kind:"object",entries:c},statements:[]})}}}else{for(let i of e.entities){let r=[],s=[];if(i.description!==void 0)s.push(C("description",J(i.description)));if(i.attributes)s.push(C("attributes",{kind:"list",items:i.attributes.map((a)=>J(a))}));if(i.ref!==void 0)if(s.length===0)r.push(M("ref",fe(i.ref)));else s.push(C("ref",fe(i.ref)));let o=ke(r);n.push({kind:"entity",id:i.id,title:i.title,...o?{attrs:o}:{},statements:s})}if(e.relations.length>0)n.push({kind:"relations",statements:e.relations.map((i)=>({kind:"edge",op:"--",from:{kind:"node",value:i.from},to:{kind:"node",value:i.to},label:i.title,attrs:{kind:"object",entries:[M("from_count",J(i.from_count)),M("to_count",J(i.to_count))]}}))})}return De(e,t,n)}function Lr(e,t,n){O(t,n,e.span),t.diagnostics.push({code:"JIKU_EXTENSION_BLOCK",severity:"warning",message:`拡張ブロック ${e.type}（#${e.id}）の内容は検証されません。`,path:n,...e.span?{span:e.span}:{}});let i={};P(i,e.attrs,e.statements,t,`${n}.properties`);let r=[];for(let[s,o]of e.sections.entries()){let a=`${n}.sections.${s}`;if(o.kind===void 0){R(t,"JIKU_UNEXPECTED_SECTION",'拡張ブロックのセクションには種類を指定してください（例: [task #a] "タイトル"）。',a,o.span);continue}let c={};P(c,o.attrs,o.statements,t,`${a}.properties`),O(t,a,o.span),r.push({kind:o.kind,...o.id!==void 0?{id:o.id}:{},...o.key!==void 0?{key:o.key}:{},...o.title!==void 0?{title:o.title}:{},...Object.keys(c).length>0?{properties:c}:{}})}return{type:e.type,id:e.id,title:e.title,...Object.keys(i).length>0?{properties:i}:{},...r.length>0?{sections:r}:{}}}function Pr(e){let t=(e.sections??[]).map((n)=>({kind:n.kind,...n.id!==void 0?{id:n.id}:{},...n.key!==void 0?{key:n.key}:{},...n.title!==void 0?{title:n.title}:{},statements:Object.entries(n.properties??{}).map(([i,r])=>C([i],ye(r)))}));return{type:e.type,id:e.id,title:e.title,statements:Object.entries(e.properties??{}).map(([n,i])=>C([n],ye(i))),sections:t}}var Oa=new Set(["to","event"]),La=new Set(["from","to","event"]);function ei(e,t,n){if(O(t,n,e.span),!Ar(e,t,n))return null;if(e.to.kind!=="node")return R(t,"JIKU_STATE_EDGE_TO","状態遷移の遷移先には状態名（識別子または文字列）を指定してください。",n,e.span),null;if(e.from.kind!=="wildcard"&&e.from.kind!=="node")return R(t,"JIKU_STATE_EDGE_FROM","状態遷移の遷移元には状態名または *（作成遷移）を指定してください。",n,e.span),null;let i=Ue(e.attrs,t,n),r=e.label??(typeof i.event==="string"?i.event:void 0);if(r===void 0)return R(t,"JIKU_STATE_EDGE_EVENT",'状態遷移にはイベント名（: "イベント"）を指定してください。',n,e.span),null;if(e.label===void 0)delete i.event;if(e.from.kind==="wildcard"){let o={event:r,to:e.to.value};return ze(o,i,t,n,e.attrs?.span??e.span,Oa),{isCreation:!0,entry:o}}let s={from:e.from.value,event:r,to:e.to.value};return ze(s,i,t,n,e.attrs?.span??e.span,La),{isCreation:!1,entry:s}}function Nr(e,t){if(!e)return;for(let n of e){let i=ke(n.attributes?[M("attributes",{kind:"list",items:n.attributes.map((r)=>J(r))})]:[]);t.push({kind:"state",...Ye(n.name)?{id:n.name}:{key:n.name},title:n.description,...i?{attrs:i}:{},statements:[]})}}function Pa(e,t){if(!e)return;if(e.axes)for(let[n,i]of Object.entries(e.axes))t.push(M(["requires","axes",n],{kind:"list",items:i.map(N)}));if(e.flags)for(let[n,i]of Object.entries(e.flags))t.push(M(["requires","flags",n],{kind:"boolean",value:i}))}function Na(e,t){if(!e)return;for(let[n,i]of Object.entries(e))t.push(M(["set_flags",n],{kind:"boolean",value:i}))}function Kr(e,t){if(e.initial!==void 0)t.push(C("initial",N(e.initial)));if(e.terminal)t.push(C("terminal",{kind:"list",items:e.terminal.map(N)}));let n=(i,r)=>{if(i.guard!==void 0)r.push(M("guard",J(i.guard)));if(Pa(i.requires,r),Na(i.set_flags,r),i.sync!==void 0)r.push(M("sync",N(i.sync)));if(i.decision_ref!==void 0)r.push(M("decision_ref",fe(i.decision_ref)));if(i.decision_outcome!==void 0)r.push(M("decision_outcome",J(i.decision_outcome)));if(i.allowed_roles!==void 0)r.push(M("allowed_roles",{kind:"list",items:i.allowed_roles.map(N)}));if(i.ref!==void 0)r.push(M("ref",fe(i.ref)))};if(e.creation_transitions)for(let i of e.creation_transitions){let r=[];n(i,r);let s=ke(r);t.push({kind:"edge",op:"->",from:{kind:"wildcard"},to:{kind:"node",value:i.to},label:i.event,...s?{attrs:s}:{}})}for(let i of e.transitions){let r=[];n(i,r);let s=ke(r);t.push({kind:"edge",op:"->",from:{kind:"node",value:i.from},to:{kind:"node",value:i.to},label:i.event,...s?{attrs:s}:{}})}}function Vr(e,t,n){let i=new Set(["edge"]),r=je(e,t,n,i),s=z(r,"states",t,n),o=z(r,"creation_transitions",t,n),a=z(r,"transitions",t,n),c=z(r,"axes",t,n),l=z(r,"flags",t,n),u=z(r,"invariants",t,n),d=[],f=[],k=[],m;for(let p of e.statements)if(p.kind==="edge"){d.push({label:"遷移文（->）",span:p.span});let y=p.from.kind==="wildcard"?`${n}.creation_transitions.${o.length}`:`${n}.transitions.${a.length}`,h=ei(p,t,y);if(h)if(h.isCreation)o.push(h.entry);else a.push(h.entry)}for(let p of e.sections){let y=p.kind??"";if(y==="flag"){let h=`${n}.flags.${l.length}`,g=ee(p,We,t,h);P(g,p.attrs,p.statements,t,h),l.push(g)}else if(y==="invariant"){let h=`${n}.invariants.${u.length}`,g=ee(p,{id:"id",title:"description"},t,h);P(g,p.attrs,p.statements,t,h),u.push(g)}else if(y==="axis"){f.push({label:"[axis]",span:p.span});let h=`${n}.axes.${c.length}`,g=ee(p,We,t,h);P(g,p.attrs,p.statements,t,h,{allowedKinds:i});let b=z(g,"states",t,h),T=z(g,"creation_transitions",t,h),B=z(g,"transitions",t,h);for(let E of p.statements)if(E.kind==="edge"){let S=E.from.kind==="wildcard"?`${h}.creation_transitions.${T.length}`:`${h}.transitions.${B.length}`,I=ei(E,t,S);if(I)if(I.isCreation)T.push(I.entry);else B.push(I.entry)}if(b.length>0)g.states=b;if(T.length>0)g.creation_transitions=T;g.transitions=B,c.push(g),m={axis:g,path:h,states:b}}else if(y==="state"){let h=p.id??p.key;if(m){let g=m.states,b=`${m.path}.states.${g.length}`,T={};if(h!==void 0)T.name=h;if(p.title!==void 0)T.description=p.title;O(t,b,p.span),P(T,p.attrs,p.statements,t,b),g.push(T),m.axis.states=g}else if(r.mode==="multi")R(t,"JIKU_ORPHAN_STATE","mode = multi では [state] を [axis #id] の後ろに記述してください。",n,p.span);else{let g=`${n}.states.${s.length}`,b={};if(h!==void 0)b.name=h;if(p.title!==void 0)b.description=p.title;O(t,g,p.span),P(b,p.attrs,p.statements,t,g),s.push(b),k.push(p.span)}}else if(y==="transitions"){un(p,t,n),d.push({label:"[transitions]",span:p.span});for(let h of p.statements)if(h.kind==="edge"){let g=h.from.kind==="wildcard"?`${n}.creation_transitions.${o.length}`:`${n}.transitions.${a.length}`,b=ei(h,t,g);if(b)if(b.isCreation)o.push(b.entry);else a.push(b.entry)}else R(t,"JIKU_UNEXPECTED_STATEMENT","[transitions] 内では遷移（->）のみ記述できます。",n,h.span)}else R(t,"JIKU_UNKNOWN_SECTION",`state_transitions ブロックでは未対応のセクション [${y}] です。`,n,p.span)}if(r.mode===void 0)r.mode=c.length>0?"multi":"single";if(r.mode==="multi"){for(let p of k)R(t,"JIKU_ORPHAN_STATE","mode = multi では [state] を [axis #id] の後ろに記述してください。",n,p);for(let p of d)R(t,"JIKU_MODE_MISMATCH",`mode = multi ではトップレベルの ${p.label} を使用できません（[axis #id] 内に記述してください）。`,n,p.span);r.axes=c}else if(r.mode==="single"){for(let p of f)R(t,"JIKU_MODE_MISMATCH",`mode = single では ${p.label} を使用できません（mode = multi を指定してください）。`,n,p.span);if(s.length>0)r.states=s;if(o.length>0)r.creation_transitions=o;r.transitions=a}if(l.length>0)r.flags=l;if(u.length>0)r.invariants=u;return r}function Fr(e){let t=[C("mode",N(e.mode))],n=[];if(e.flags)for(let i of e.flags){let r=[];if(i.default!==void 0)r.push(C("default",{kind:"boolean",value:i.default}));if(i.description!==void 0)r.push(C("description",J(i.description)));if(i.set_when!==void 0)r.push(C("set_when",J(i.set_when)));if(i.clear_when!==void 0)r.push(C("clear_when",J(i.clear_when)));if(i.impact!==void 0)r.push(C("impact",J(i.impact)));n.push({kind:"flag",id:i.id,title:i.title,statements:r})}if(e.mode==="single")Kr(e,t),Nr(e.states,n);else for(let i of e.axes){let r=[];if(i.description!==void 0)r.push(C("description",J(i.description)));Kr(i,r),n.push({kind:"axis",id:i.id,title:i.title,statements:r}),Nr(i.states,n)}if(e.invariants){let i=(r,s,o)=>{if(s.states)o.push(C([...r,"states"],{kind:"list",items:s.states.map(N)}));if(s.axes)for(let[a,c]of Object.entries(s.axes))o.push(C([...r,"axes",a],{kind:"list",items:c.map(N)}));if(s.flags)for(let[a,c]of Object.entries(s.flags))o.push(C([...r,"flags",a],{kind:"boolean",value:c}))};for(let r of e.invariants){let s=[];if(r.forbid)i(["forbid"],r.forbid,s);if(r.precedence)i(["precedence","target"],r.precedence.target,s),i(["precedence","requires"],r.precedence.requires,s);if(r.eventually)i(["eventually","from"],r.eventually.from,s),i(["eventually","target"],r.eventually.target,s);if(r.irreversible){if(i(["irreversible","when"],r.irreversible.when,s),r.irreversible.forbid_after)i(["irreversible","forbid_after"],r.irreversible.forbid_after,s)}n.push({kind:"invariant",id:r.id,...r.description!==void 0?{title:r.description}:{},statements:s})}}return De(e,t,n)}var Ka=new Set(["values","outcomes"]);function zr(e,t,n){let i=je(e,t,n),r=z(i,"roles",t,n),s=z(i,"actions",t,n);for(let o of e.sections){let a=o.kind??"";if(a==="role"){let c=`${n}.roles.${r.length}`,l=ee(o,We,t,c);P(l,o.attrs,o.statements,t,c),r.push(l)}else if(a==="action"){let c=`${n}.actions.${s.length}`,l=ee(o,{title:"action"},t,c);P(l,o.attrs,o.statements,t,c),s.push(l)}else R(t,"JIKU_UNKNOWN_SECTION",`permission_matrix ブロックでは未対応のセクション [${a}] です。`,n,o.span)}return i.roles=r,i.actions=s,i}function Ur(e){let t=[];for(let n of e.roles){let i=ke(n.description!==void 0?[M("description",J(n.description))]:[]);t.push({kind:"role",id:n.id,title:n.title,...i?{attrs:i}:{},statements:[]})}for(let n of e.actions){let i=[];if(n.resource!==void 0)i.push(C("resource",J(n.resource)));for(let[r,s]of Object.entries(n.permissions))i.push(C(["permissions",r],N(s)));if(n.condition!==void 0)i.push(C("condition",J(n.condition)));if(n.role_conditions)for(let[r,s]of Object.entries(n.role_conditions))i.push(C(["role_conditions",r],J(s)));if(n.ref!==void 0)i.push(C("ref",fe(n.ref)));t.push({kind:"action",title:n.action,statements:i})}return De(e,[],t)}function Va(e,t,n,i,r,s){let o=[];for(let[u,d]of e.entries()){let f=se(d,r,`${s}.values.${u}`);if(f===oe)continue;if(typeof f==="number")o.push(String(f));else if(Array.isArray(f))o.push(f.map((k)=>typeof k==="number"?String(k):k));else o.push(f)}let a=[];for(let[u,d]of t.entries()){let f=se(d,r,`${s}.outcomes.${u}`);if(f!==oe)a.push(f)}let c=Ue(n,r,s);O(r,s,i);let l={values:o,outcomes:a};return ze(l,c,r,s,n?.span??i,Ka),l}function Fa(e,t,n){if(e.outcomes===void 0)return R(t,"JIKU_DECISION_PIPE_ARROW",'decision_table のルール行には => で条件と結果を区切ってください（例: | "条件" => "結果" |）。',n,e.span),null;return Va(e.cells,e.outcomes,e.attrs,e.span,t,n)}function qr(e,t,n,i){let r=[];for(let[s,o]of e.entries()){let a=se(o,t,`${n}.${s}`);if(a!==oe)r.push(a)}return O(t,n,i),r}function Wr(e,t,n){let r=je(e,t,n,new Set(["pipe_row","pipe_sep"]));for(let c of["conditions","outcome_columns","rules"]){if(r[c]===void 0)continue;R(t,"JIKU_DECISION_PROPERTY",`decision_table ブロックの ${c} はプロパティではなくパイプ判定表（| "条件" => "結果" | と | --- => --- |）で記述してください。`,`${n}.${c}`,t.spanMap.get(`${n}.${c}`)??e.span),delete r[c]}let s=[],o=[];for(let[c,l]of e.statements.entries())if(l.kind==="pipe_sep")o.push(c);if(o.length>1){let c=o[1],l=c!==void 0?e.statements[c]:void 0;R(t,"JIKU_DECISION_DUPLICATE_SEP","decision_table ブロック内にパイプ区切り行（| --- => --- |）を複数記述できません。",n,l?.span)}let a=o[0];if(a===void 0){let c=e.statements.find((l)=>l.kind==="pipe_row");R(t,c?"JIKU_DECISION_MISSING_SEP":"JIKU_DECISION_MISSING_HEADER",c?"decision_table のパイプ見出し行の直後に区切り行（| --- => --- |）を記述してください。":'decision_table ブロックには見出し行（| "条件" => "結果" |）と区切り行（| --- => --- |）を記述してください。',`${n}.conditions`,c?.span??e.span)}else{let c=e.statements[a],l=e.statements.slice(0,a).filter((d)=>d.kind==="pipe_row"),u=l[0];if(!u)R(t,"JIKU_DECISION_MISSING_HEADER","パイプ区切り行（| --- => --- |）の直前に見出し行を指定してください。",n,c.span);else if(l.length>1)R(t,"JIKU_DECISION_HEADER_ROWS","パイプ区切り行（| --- => --- |）の前に記述できる見出し行はパイプ行 1 行のみです。",n,l.at(-1)?.span);else{if(u.attrs)R(t,"JIKU_DECISION_HEADER_ATTRS","decision_table のパイプ見出し行には末尾属性 { ... } を指定できません。",`${n}.conditions`,u.attrs.span??u.span);if(c.leftCount!==u.cells.length)R(t,"JIKU_DECISION_SEP_MISMATCH",`パイプ区切り行の条件列数（${c.leftCount}）が見出し条件列数（${u.cells.length}）と一致しません。`,`${n}.conditions`,c.span);if(u.outcomes&&u.outcomes.length>0){if(c.rightCount!==u.outcomes.length)R(t,"JIKU_DECISION_SEP_MISMATCH",`パイプ区切り行の結果列数（${c.rightCount??0}）が見出し結果列数（${u.outcomes.length}）と一致しません。`,`${n}.outcome_columns`,c.span)}else if(c.rightCount!==void 0&&c.rightCount>1)R(t,"JIKU_DECISION_SEP_MISMATCH",`結果見出し省略時のパイプ区切り行の結果列数は 0 または 1 列（推奨: 1 列）にしてください（指定: ${c.rightCount}）。`,`${n}.outcome_columns`,c.span);if(r.conditions=qr(u.cells,t,`${n}.conditions`,u.span),u.outcomes&&u.outcomes.length>0)r.outcome_columns=qr(u.outcomes,t,`${n}.outcome_columns`,u.span)}for(let d of e.statements.slice(a+1)){if(d.kind!=="pipe_row")continue;let f=Fa(d,t,`${n}.rules.${s.length}`);if(f)s.push(f)}}for(let c of e.sections)R(t,"JIKU_UNKNOWN_SECTION",`decision_table ブロックでは未対応のセクション [${c.kind??""}] です。`,n,c.span);return r.rules=s,r}var qa=/^(-?\d+(?:\.\d+)?)(\.\.<?)(-?\d+(?:\.\d+)?)$/,za=/^(<=|>=|<|>|!=)\s*(-?\d+(?:\.\d+)?)$/,Ua=/^!=\s*"((?:[^"\\]|\\.)*)"$/;function ti(e){let t=qa.exec(e);if(t){let r=Number(t[1]),s=Number(t[3]);if(Number.isFinite(r)&&Number.isFinite(s))return{kind:"range",min:r,max:s,exclusive:t[2]==="..<"}}let n=za.exec(e);if(n){let r=Number(n[2]);if(Number.isFinite(r))return{kind:"predicate",op:n[1],value:{kind:"number",value:r}}}let i=Ua.exec(e);if(i)try{return{kind:"predicate",op:"!=",value:{kind:"string",value:JSON.parse(`"${i[1]}"`)}}}catch{}return J(e)}function Hr(e){let t=[];if(e.description!==void 0)t.push(C("description",J(e.description)));if(e.hit_policy!==void 0)t.push(C("hit_policy",N(e.hit_policy)));if(e.condition_domains)for(let n of e.conditions){let i=e.condition_domains[n];if(!i)continue;t.push(C(["condition_domains",n],{kind:"list",items:i.map((r)=>ti(r))}))}t.push({kind:"pipe_row",cells:e.conditions.map((n)=>J(n)),outcomes:e.outcome_columns?e.outcome_columns.map((n)=>J(n)):[]}),t.push({kind:"pipe_sep",leftCount:e.conditions.length,rightCount:e.outcome_columns?e.outcome_columns.length:1});for(let n of e.rules){let i=ke(n.reason!==void 0?[M("reason",J(n.reason))]:[]);t.push({kind:"pipe_row",cells:n.values.map((r)=>Array.isArray(r)?{kind:"list",items:r.map((s)=>ti(s))}:ti(r)),outcomes:n.outcomes.map((r)=>J(r)),...i?{attrs:i}:{}})}return De(e,t)}function Wa(e,t,n){let i=je(e,t,n),r=z(i,"scenarios",t,n);for(let s of e.sections){let o=s.kind??"";if(o==="scenario"){let a=`${n}.scenarios.${r.length}`,c=ee(s,{title:"title"},t,a);P(c,s.attrs,s.statements,t,a),r.push(c)}else if(o==="case"){let a=r[r.length-1];if(!a){R(t,"JIKU_ORPHAN_CASE","[case #id] は [scenario] の後ろに記述してください。",n,s.span);continue}let c=Ct(a,"cases",t,`${n}.scenarios.${r.length-1}`),l=`${n}.scenarios.${r.length-1}.cases.${c.length}`,u=ee(s,{id:"id"},t,l),d=[],f=[];for(let k of s.statements)if(k.kind==="property"&&k.key.length>=2&&k.key[0]==="input"){let m=k.key.slice(1).join("."),p=`${l}.inputs.${d.length}`;O(t,p,k.span);let y=se(k.value,t,`${p}.value`);if(y!==oe)d.push({name:m,value:y})}else f.push(k);if(P(u,s.attrs,f,t,l),d.length>0){let k=Ct(u,"inputs",t,l);u.inputs=[...k,...d]}c.push(u),a.cases=c}else R(t,"JIKU_UNKNOWN_SECTION",`acceptance_criteria ブロックでは未対応のセクション [${o}] です。`,n,s.span)}return i.scenarios=r,i}function Ha(e,t,n){let i=je(e,t,n),r=z(i,"parameters",t,n),s=Dr(i,"responses",t,n),o;for(let a of e.sections){let c=a.kind??"";if(c==="param"){let l=`${n}.parameters.${r.length}`,u=ee(a,{id:"name",key:"name",title:"name"},t,l);P(u,a.attrs,a.statements,t,l),r.push(u)}else if(c==="request_body"){let l=`${n}.request_body`,u=ee(a,{title:"description"},t,l);P(u,a.attrs,a.statements,t,l),qe(i,["request_body"],u,t,n,a.span)}else if(c==="response"){let l=a.key??a.id;if(!l){R(t,"JIKU_RESPONSE_STATUS",'[response "200"] のようにステータスコードを指定してください。',n,a.span);continue}let u=`${n}.responses.${l}`,d={};if(a.title!==void 0)d.description=a.title;O(t,u,a.span),P(d,a.attrs,a.statements,t,u),qe(s,[l],d,t,`${n}.responses`,a.span),o={path:u,value:d}}else if(c==="header"){if(!o){R(t,"JIKU_ORPHAN_HEADER",'[header] は [response "..."] の後ろに記述してください。',n,a.span);continue}let l=o.value,u=Ct(l,"headers",t,o.path),d=`${o.path}.headers.${u.length}`,f=ee(a,{id:"name",key:"name",title:"name"},t,d);P(f,a.attrs,a.statements,t,d),u.push(f),l.headers=u}else R(t,"JIKU_UNKNOWN_SECTION",`api_operation ブロックでは未対応のセクション [${c}] です。`,n,a.span)}if(r.length>0)i.parameters=r;return i.responses=s,i}function Zr(e,t,n,i){let r=`blocks.${n}`,s=i?.get(e.type);if(s){if(s.lower)return s.lower(e,t,r);if(!lt.has(e.type))return Jr(e,t,r)}if(ct(e.type))return Lr(e,t,r);switch(e.type){case"state_transitions":return Vr(e,t,r);case"decision_table":return Wr(e,t,r);case"permission_matrix":return zr(e,t,r);case"acceptance_criteria":return Wa(e,t,r);case"api_operation":return Ha(e,t,r);case"data_model":return Br(e,t,r);default:{let o=je(e,t,r);if(e.sections.length>0)R(t,"JIKU_UNEXPECTED_SECTION",`${e.type} ブロックでは子セクション [${e.sections[0]?.kind??""}] を使用できません。`,r,e.sections[0]?.span);return o}}}function Gr(e,t,n){for(let[i,r]of Object.entries(t))if(n.push(C([...e,i,"schema"],ye(r.schema))),r.example!==void 0)n.push(C([...e,i,"example"],ye(r.example)))}function ni(e,t){let n=t?.get(e.type);if(n){if(n.emit)return n.emit(e);if(!lt.has(e.type))return Mr(e)}if(Dt(e))return Pr(e);switch(e.type){case"state_transitions":return Fr(e);case"decision_table":return Hr(e);case"permission_matrix":return Ur(e);case"data_model":return Or(e);case"acceptance_criteria":{let i=[];for(let r of e.scenarios){let s=[C("given",J(r.given)),C("when",J(r.when)),C("then",J(r.then))];if(r.ref!==void 0)s.push(C("ref",fe(r.ref)));i.push({kind:"scenario",title:r.title,statements:s});for(let o of r.cases??[]){let a=[];for(let c of o.inputs)a.push(C(["input",c.name],ye(c.value)));if(a.push(C("expected",J(o.expected))),o.requirement_ref!==void 0)a.push(C("requirement_ref",fe(o.requirement_ref)));i.push({kind:"case",id:o.id,statements:a})}}return De(e,[],i)}case"api_operation":{let i=[C("method",N(e.method)),C("path",J(e.path))];if(e.description!==void 0)i.push(C("description",J(e.description)));if(e.authentication!==void 0)i.push(C("authentication",J(e.authentication)));if(e.common_response_refs)i.push(C("common_response_refs",{kind:"list",items:e.common_response_refs.map(fe)}));let r=[];for(let s of e.parameters??[]){let o=[M("in",N(s.in)),M("type",J(s.type)),M("required",{kind:"boolean",value:s.required})];if(s.description!==void 0)o.push(M("description",J(s.description)));if(s.example!==void 0)o.push(M("example",J(s.example)));r.push({kind:"param",key:s.name,attrs:{kind:"object",entries:o},statements:[]})}if(e.request_body){let s=[];if(e.request_body.required!==void 0)s.push(C("required",{kind:"boolean",value:e.request_body.required}));Gr(["content"],e.request_body.content,s),r.push({kind:"request_body",...e.request_body.description!==void 0?{title:e.request_body.description}:{},statements:s})}for(let[s,o]of Object.entries(e.responses)){let a=[];if(o.error_ref!==void 0)a.push(C("error_ref",fe(o.error_ref)));if(o.content)Gr(["content"],o.content,a);r.push({kind:"response",key:s,title:o.description,statements:a});for(let c of o.headers??[]){let l=[M("type",J(c.type))];if(c.description!==void 0)l.push(M("description",J(c.description)));if(c.example!==void 0)l.push(M("example",J(c.example)));r.push({kind:"header",key:c.name,attrs:{kind:"object",entries:l},statements:[]})}}return De(e,i,r)}default:throw Error(`未対応のブロック種別です: ${JSON.stringify(e)}`)}}var Qr=sn;function Jt(e){if(!e)return"SPEC-DOC";let n=(e.split(/[/\\]/).pop()??"").replace(/\.(?:md|markdown|jiku)$/i,""),i=n.replace(/[^A-Za-z0-9_-]+/g,"-").replace(/^-+|-+$/g,"");if(/[^\x00-\x7F]/.test(n)){let s=2166136261;for(let o of new TextEncoder().encode(n))s=Math.imul(s^o,16777619);return`DOC-${(s>>>0).toString(16).padStart(8,"0")}`}if(!i)return"SPEC-DOC";let r=/^[A-Za-z]/.test(i)?i:`S-${i}`;return Ve.test(r)?r:"SPEC-DOC"}function pn(e,t){let n=t;while(n.length>0){let i=e.get(n);if(i)return i;let r=n.lastIndexOf(".");if(r<0)break;n=n.slice(0,r)}return e.get("document")}function es(e){let t=e.span?`${e.span.start.line}行目${e.span.start.col}列目: `:"",n=e.path?`${e.path}: `:"";return`${t}${n}${e.message}`}function Mt(e,t){if(e.length>an)return{valid:!1,ast:{properties:[],blocks:[]},diagnostics:[{code:"JIKU_MAX_LENGTH",severity:"error",message:"Jiku が 100 万文字を超えています。",path:"document"}],tbdItems:[],references:[]};let n=Ke(e),i=Tr(t?.allowTbd??!1);i.diagnostics.push(...n.diagnostics);let r={blocks:[]};if(O(i,"document",n.ast.header?.span??n.ast.span),!n.ast.header)if(t?.allowMissingHeader){let h=t.implicitSpecKey??"SPEC-DOC";r.spec_key=h,r.title=t.implicitTitle??h,O(i,"spec_key",n.ast.span),O(i,"title",n.ast.span),P(r,void 0,n.ast.properties,i,"")}else R(i,"JIKU_MISSING_HEADER",'ファイル先頭に文書ヘッダ（例: [spec REV-001] "タイトル"）を指定してください。',"document",n.ast.span);else r.spec_key=n.ast.header.specKey,r.title=n.ast.header.title,O(i,"spec_key",n.ast.header.span),O(i,"title",n.ast.header.span),P(r,n.ast.header.attrs,n.ast.properties,i,"");if(typeof r.spec_key==="string"&&r.spec_key.length>0)i.currentSpecKey=r.spec_key;if(r.version===void 0)r.version=Qr;let s=t?.registry,o=n.ast.blocks.map((h,g)=>Zr(h,i,g,s));if(r.blocks=o,i.diagnostics.some((h)=>h.severity==="error"))return{valid:!1,ast:n.ast,diagnostics:i.diagnostics,tbdItems:i.tbdItems,references:i.references,spanMap:i.spanMap};if(!(s!==void 0&&o.some((h)=>{let g=typeof h.type==="string"?h.type:"";return s.has(g)&&!lt.has(g)}))){let h=kt(cn,r);if(!h.success){let g=Xn(h.issues,r);for(let b of g.entries){let T=pn(i.spanMap,b.path);i.diagnostics.push({code:"JIKU_SCHEMA_INVALID",severity:"error",message:b.message,path:b.path,...T?{span:T}:{}})}if(g.hintLine)i.diagnostics.push({code:"JIKU_SCHEMA_HINT",severity:"info",message:g.hintLine});return{valid:!1,ast:n.ast,diagnostics:i.diagnostics,tbdItems:i.tbdItems,references:i.references,spanMap:i.spanMap}}if(s){let g=h.output.spec_key;for(let b=0;b<h.output.blocks.length;b+=1){let T=h.output.blocks[b],B=s.get(T.type);if(B?.validate){let E=dn(B,T,{specKey:g,blockIndex:b,basePath:`blocks.${b}`,spanMap:i.spanMap});i.diagnostics.push(...E.diagnostics)}}if(i.diagnostics.some((b)=>b.severity==="error"))return{valid:!1,ast:n.ast,diagnostics:i.diagnostics,tbdItems:i.tbdItems,references:i.references,spanMap:i.spanMap}}return{valid:!0,document:h.output,ast:n.ast,diagnostics:i.diagnostics,tbdItems:i.tbdItems,references:i.references,spanMap:i.spanMap}}let l=[],u=[],d=new Set;for(let h=0;h<o.length;h+=1){let g=o[h],b=typeof g.id==="string"?g.id:"";if(b)if(d.has(b)){let E=`blocks.${h}`;i.diagnostics.push({code:"JIKU_SCHEMA_INVALID",severity:"error",message:"ブロック ID が重複しています。",path:E,...pn(i.spanMap,E)?{span:pn(i.spanMap,E)}:{}})}else d.add(b);let T=typeof g.type==="string"?g.type:"",B=s?.get(T);if(B&&!lt.has(T))u.push({index:h,block:g,def:B});else l.push({index:h,block:g})}let f={...r,blocks:l.length>0?l.map((h)=>h.block):[{type:"x-jiku.probe",id:"probe",title:"probe"}]},k=kt(cn,f);if(!k.success){let h=Xn(k.issues,f);for(let g of h.entries){let b=g.path.replace(/^blocks\.(\d+)/,(B,E)=>{let S=l[Number(E)]?.index;return S!==void 0?`blocks.${S}`:`blocks.${E}`}),T=pn(i.spanMap,b);i.diagnostics.push({code:"JIKU_SCHEMA_INVALID",severity:"error",message:g.message,path:b,...T?{span:T}:{}})}}let m=typeof r.spec_key==="string"?r.spec_key:"SPEC-DOC",p=new Map;if(k.success&&l.length>0)for(let h=0;h<l.length;h+=1){let g=l[h].index,b=k.output.blocks[h];p.set(g,b);let T=s?.get(b.type);if(T?.validate){let B=dn(T,b,{specKey:m,blockIndex:g,basePath:`blocks.${g}`,spanMap:i.spanMap});i.diagnostics.push(...B.diagnostics)}}for(let h of u){let g=dn(h.def,h.block,{specKey:m,blockIndex:h.index,basePath:`blocks.${h.index}`,spanMap:i.spanMap});if(i.diagnostics.push(...g.diagnostics),g.valid)p.set(h.index,g.value)}if(!k.success||i.diagnostics.some((h)=>h.severity==="error"))return{valid:!1,ast:n.ast,diagnostics:i.diagnostics,tbdItems:i.tbdItems,references:i.references,spanMap:i.spanMap};let y=[];for(let h=0;h<o.length;h+=1){let g=p.get(h);if(g)y.push(g)}return{valid:!0,document:{...k.output,blocks:y},ast:n.ast,diagnostics:i.diagnostics,tbdItems:i.tbdItems,references:i.references,spanMap:i.spanMap}}class Bt extends Error{diagnostics;constructor(e,t=e){super(t.map(es).join(`
`));this.name="JikuSpecError",this.diagnostics=e}}function Ga(e,t){let n=Mt(e,{allowTbd:!1,...t?{registry:t}:{}});if(!n.valid||!n.document||!n.ast)throw new Bt(n.diagnostics.filter((i)=>i.severity==="error"),n.diagnostics.filter((i)=>i.severity==="error"||i.severity==="info"&&i.code==="JIKU_SCHEMA_HINT"));return{document:n.document,ast:n.ast}}function Za(e,t){if(t===null)return{kind:"null"};switch(on[e].form){case"number":return{kind:"number",value:t};case"symbol":return N(t);case"string":return J(t)}}function dt(e,t){let n=[C("version",{kind:"number",value:e.version})];for(let i of Wn){let r=e[i];if(r!==void 0)n.push(C(i,Za(i,r)))}return{header:{specKey:e.spec_key,title:e.title},properties:n,blocks:e.blocks.map((i)=>ni(i,t))}}function Xa(e){let t=Me(e);if(t.length>an)throw new Bt([{code:"JIKU_MAX_LENGTH",severity:"error",message:"正規形の Jiku が 100 万文字を超えています。"}]);return t}function ts(e,t){let{document:n,ast:i}=Ga(e,t?.registry),r=dt(n,t?.registry);return Qe(i,r),Xa(r)}function Ot(e,t){return gt(ni(e,t?.registry))}var Xr=(e,t)=>{if(e.sectionKind===void 0||t.key.length<2)return;let n=lt.get(e.blockType)?.orderedProperties;if(!n)return;let i=t.key[0];return n.some((r)=>r.sectionKind===e.sectionKind&&r.prefix===i)?i:void 0};function ri(e,t,n){let i=Ke(e),r=Ke(t);if(!n?.registry)return It(i.ast,r.ast,{orderedPropertyGroup:Xr});let s=n.registry,o=(a,c)=>{let l=Xr(a,c);if(l!==void 0)return l;if(a.sectionKind===void 0||c.key.length<2)return;let u=s.get(a.blockType)?.orderedProperties;if(!u)return;let d=c.key[0];return u.some((f)=>f.sectionKind===a.sectionKind&&f.prefix===d)?d:void 0};return It(i.ast,r.ast,{orderedPropertyGroup:o})}function ns(e,t){let n=e.spanMap?new Map([...e.spanMap.entries()].map(([i,r])=>[i,tt(r,t)])):void 0;return{...e,ast:Et(e.ast,t),diagnostics:e.diagnostics.map((i)=>i.span?{...i,span:tt(i.span,t)}:i),tbdItems:e.tbdItems.map((i)=>i.span?{...i,span:tt(i.span,t)}:i),references:e.references.map((i)=>i.span?{...i,span:tt(i.span,t)}:i),...n?{spanMap:n}:{}}}function is(e,t){let n=t?.specKey??e.frontmatterSpecKey,i=n&&Ve.test(n)?n:Jt(t?.filePath),r=t?.title??e.frontmatterTitle??e.firstHeading??i;return{specKey:i,title:r}}function rs(e,t){let n=we(e);if(!n.hasJiku)return{valid:!1,ast:{properties:[],blocks:[]},diagnostics:[{code:"JIKU_MARKDOWN_NO_JIKU",severity:"error",message:"Markdown ファイル内に ```jiku コードブロックが見つかりません。",path:"document"}],tbdItems:[],references:[]};let{specKey:i,title:r}=is(n,t),s=Mt(n.combinedSource,{allowTbd:Boolean(t?.allowTbd),allowMissingHeader:!0,implicitSpecKey:i,implicitTitle:r,...t?.registry?{registry:t.registry}:{}});return ns(s,n.sourceMap)}function Le(e,t){let n=`${t}#`;switch(e.kind){case"ref":if(e.value.startsWith(n))e.value=e.value.slice(t.length);break;case"list":case"tuple":for(let i of e.items)Le(i,t);break;case"object":for(let i of e.entries)Le(i.value,t);break}}function Yr(e,t){let n=`${t}#`;switch(e.kind){case"property":Le(e.value,t);break;case"edge":if(e.from.kind==="ref"&&e.from.value.startsWith(n))e.from.value=e.from.value.slice(t.length);if(e.to.kind==="ref"&&e.to.value.startsWith(n))e.to.value=e.to.value.slice(t.length);if(e.attrs)Le(e.attrs,t);break;case"pipe_row":for(let i of e.cells)Le(i,t);if(e.outcomes)for(let i of e.outcomes)Le(i,t);if(e.attrs)Le(e.attrs,t);break;case"pipe_sep":break}}function Ya(e,t){if(e.attrs)Le(e.attrs,t);for(let n of e.statements)Yr(n,t);for(let n of e.sections){if(n.attrs)Le(n.attrs,t);for(let i of n.statements)Yr(i,t)}}function ii(e,t){if(t===void 0||e.length===0)return 0;for(let i=0;i<e.length;i+=1){let r=e[i];if(t>=r.openLine&&t<=r.closeLine)return i}let n=0;for(let i=0;i<e.length;i+=1)if(e[i].openLine<=t)n=i;return n}function ss(e,t){let n=we(e);if(!n.hasJiku)return e;let{specKey:i,title:r}=is(n,t),s=Mt(n.combinedSource,{allowTbd:!1,allowMissingHeader:!0,implicitSpecKey:i,implicitTitle:r,...t?.registry?{registry:t.registry}:{}});if(!s.valid||!s.document){let m=ns(s,n.sourceMap);throw new Bt(m.diagnostics.filter((p)=>p.severity==="error"),m.diagnostics.filter((p)=>p.severity==="error"||p.severity==="info"&&p.code==="JIKU_SCHEMA_HINT"))}let o=dt(s.document,t?.registry);Qe(s.ast,o);let a=s.ast.header!==void 0;if(!a)for(let m of o.blocks)Ya(m,s.document.spec_key);let c=Et(s.ast,n.sourceMap),l=a?ii(n.fences,c.header?.span?.start.line):-1,u=n.fences.map(()=>[]);for(let m=0;m<o.blocks.length;m+=1){let p=ii(n.fences,c.blocks[m]?.span?.start.line);u[p].push(o.blocks[m])}let d=n.fences.map(()=>[]);if(!a&&c.properties.length>0){let m=new Map(o.properties.map((p)=>[p.key.join("."),p]));for(let p of c.properties){let y=m.get(p.key.join("."));if(!y)continue;let h=ii(n.fences,p.span?.start.line);d[h].push(y)}}let f=n.fences.length-1,k=n.fences.map((m,p)=>{let y=p===l,h=u[p],g=y?o.properties:d[p],b=p===f?o.trailingComments:void 0;if(!y&&g.length===0&&h.length===0&&!b?.length)return m.rawBody;return Me({...y&&o.header?{header:o.header}:{},properties:g,blocks:h,...b?{trailingComments:b}:{}})});return ht(e,n.fences,k)}function ve(e,t){if(t?.filePath&&me(t.filePath))return rs(e,t);return Mt(e,{allowTbd:Boolean(t?.allowTbd),...t?.registry?{registry:t.registry}:{}})}function si(e,t){if(t?.filePath&&me(t.filePath))return ss(e,t);return ts(e,t?.registry?{registry:t.registry}:void 0)}function Lt(e,t={}){return K("logic.analyze_decision_table_symbolic",{block:e,options:t})}function os(e,t=[]){return K("logic.verify_cross_block",{doc:{spec_key:e.spec_key??"__page__",title:e.title??"",blocks:e.blocks},relatedDocs:t.map((n)=>({spec_key:n.spec_key,title:n.title??"",blocks:n.blocks}))})}function oi(e,t=[]){return K("logic.suggest_spec_repairs",{doc:{spec_key:e.spec_key??"__page__",title:e.title??"",blocks:e.blocks},relatedDocs:t.map((n)=>({spec_key:n.spec_key,title:n.title??"",blocks:n.blocks}))})}function as(e,t={}){return K("engine.verify_certificate",{source:e,...t.filename?{filename:t.filename}:{},allowTbd:t.allowTbd??!1})}function cs(e){return K("logic.build_state_machine_model",e)}function Pt(e,t={}){return K("logic.analyze_state_machine",{block:e,options:t})}function Nt(e){return K("logic.detect_decision_table_gaps",e)}function Kt(e){return K("logic.detect_decision_table_conflicts",e)}function ls(e,t){let n=t instanceof Map?[...t.values()]:Array.isArray(t)?t:[];return K("logic.verify_acceptance_against_decision_tables",{doc:{spec_key:e.spec_key,blocks:e.blocks},relatedDocs:n.map((i)=>({spec_key:i.spec_key,blocks:i.blocks}))})}function us(e,t,n={}){return K("logic.diff_spec_behavior",{before:{spec_key:e.spec_key,blocks:e.blocks},after:{spec_key:t.spec_key,blocks:t.blocks},options:n})}function fn(e,t){return K("logic.contract_changes",[e,t])}var{execFileSync:ad}=(()=>({}));var{stat:ld}=(()=>({}));function Ae(e){if(typeof e!=="string")throw TypeError("Path must be a string. Received "+JSON.stringify(e))}function ds(e,t){var n="",i=0,r=-1,s=0,o;for(var a=0;a<=e.length;++a){if(a<e.length)o=e.charCodeAt(a);else if(o===47)break;else o=47;if(o===47){if(r===a-1||s===1);else if(r!==a-1&&s===2){if(n.length<2||i!==2||n.charCodeAt(n.length-1)!==46||n.charCodeAt(n.length-2)!==46){if(n.length>2){var c=n.lastIndexOf("/");if(c!==n.length-1){if(c===-1)n="",i=0;else n=n.slice(0,c),i=n.length-1-n.lastIndexOf("/");r=a,s=0;continue}}else if(n.length===2||n.length===1){n="",i=0,r=a,s=0;continue}}if(t){if(n.length>0)n+="/..";else n="..";i=2}}else{if(n.length>0)n+="/"+e.slice(r+1,a);else n=e.slice(r+1,a);i=a-r-1}r=a,s=0}else if(o===46&&s!==-1)++s;else s=-1}return n}function Qa(e,t){var n=t.dir||t.root,i=t.base||(t.name||"")+(t.ext||"");if(!n)return i;if(n===t.root)return n+i;return n+e+i}function mn(){var e="",t=!1,n;for(var i=arguments.length-1;i>=-1&&!t;i--){var r;if(i>=0)r=arguments[i];else{if(n===void 0)n=process.cwd();r=n}if(Ae(r),r.length===0)continue;e=r+"/"+e,t=r.charCodeAt(0)===47}if(e=ds(e,!t),t)if(e.length>0)return"/"+e;else return"/";else if(e.length>0)return e;else return"."}function ps(e){if(Ae(e),e.length===0)return".";var t=e.charCodeAt(0)===47,n=e.charCodeAt(e.length-1)===47;if(e=ds(e,!t),e.length===0&&!t)e=".";if(e.length>0&&n)e+="/";if(t)return"/"+e;return e}function ec(e){return Ae(e),e.length>0&&e.charCodeAt(0)===47}function tc(){if(arguments.length===0)return".";var e;for(var t=0;t<arguments.length;++t){var n=arguments[t];if(Ae(n),n.length>0)if(e===void 0)e=n;else e+="/"+n}if(e===void 0)return".";return ps(e)}function fs(e,t){if(Ae(e),Ae(t),e===t)return"";if(e=mn(e),t=mn(t),e===t)return"";var n=1;for(;n<e.length;++n)if(e.charCodeAt(n)!==47)break;var i=e.length,r=i-n,s=1;for(;s<t.length;++s)if(t.charCodeAt(s)!==47)break;var o=t.length,a=o-s,c=r<a?r:a,l=-1,u=0;for(;u<=c;++u){if(u===c){if(a>c){if(t.charCodeAt(s+u)===47)return t.slice(s+u+1);else if(u===0)return t.slice(s+u)}else if(r>c){if(e.charCodeAt(n+u)===47)l=u;else if(u===0)l=0}break}var d=e.charCodeAt(n+u),f=t.charCodeAt(s+u);if(d!==f)break;else if(d===47)l=u}var k="";for(u=n+l+1;u<=i;++u)if(u===i||e.charCodeAt(u)===47)if(k.length===0)k+="..";else k+="/..";if(k.length>0)return k+t.slice(s+l);else{if(s+=l,t.charCodeAt(s)===47)++s;return t.slice(s)}}function nc(e){return e}function ic(e){if(Ae(e),e.length===0)return".";var t=e.charCodeAt(0),n=t===47,i=-1,r=!0;for(var s=e.length-1;s>=1;--s)if(t=e.charCodeAt(s),t===47){if(!r){i=s;break}}else r=!1;if(i===-1)return n?"/":".";if(n&&i===1)return"//";return e.slice(0,i)}function rc(e,t){if(t!==void 0&&typeof t!=="string")throw TypeError('"ext" argument must be a string');Ae(e);var n=0,i=-1,r=!0,s;if(t!==void 0&&t.length>0&&t.length<=e.length){if(t.length===e.length&&t===e)return"";var o=t.length-1,a=-1;for(s=e.length-1;s>=0;--s){var c=e.charCodeAt(s);if(c===47){if(!r){n=s+1;break}}else{if(a===-1)r=!1,a=s+1;if(o>=0)if(c===t.charCodeAt(o)){if(--o===-1)i=s}else o=-1,i=a}}if(n===i)i=a;else if(i===-1)i=e.length;return e.slice(n,i)}else{for(s=e.length-1;s>=0;--s)if(e.charCodeAt(s)===47){if(!r){n=s+1;break}}else if(i===-1)r=!1,i=s+1;if(i===-1)return"";return e.slice(n,i)}}function sc(e){Ae(e);var t=-1,n=0,i=-1,r=!0,s=0;for(var o=e.length-1;o>=0;--o){var a=e.charCodeAt(o);if(a===47){if(!r){n=o+1;break}continue}if(i===-1)r=!1,i=o+1;if(a===46){if(t===-1)t=o;else if(s!==1)s=1}else if(t!==-1)s=-1}if(t===-1||i===-1||s===0||s===1&&t===i-1&&t===n+1)return"";return e.slice(t,i)}function oc(e){if(e===null||typeof e!=="object")throw TypeError('The "pathObject" argument must be of type Object. Received type '+typeof e);return Qa("/",e)}function ac(e){Ae(e);var t={root:"",dir:"",base:"",ext:"",name:""};if(e.length===0)return t;var n=e.charCodeAt(0),i=n===47,r;if(i)t.root="/",r=1;else r=0;var s=-1,o=0,a=-1,c=!0,l=e.length-1,u=0;for(;l>=r;--l){if(n=e.charCodeAt(l),n===47){if(!c){o=l+1;break}continue}if(a===-1)c=!1,a=l+1;if(n===46){if(s===-1)s=l;else if(u!==1)u=1}else if(s!==-1)u=-1}if(s===-1||a===-1||u===0||u===1&&s===a-1&&s===o+1){if(a!==-1)if(o===0&&i)t.base=t.name=e.slice(1,a);else t.base=t.name=e.slice(o,a)}else{if(o===0&&i)t.name=e.slice(1,s),t.base=e.slice(1,a);else t.name=e.slice(o,s),t.base=e.slice(o,a);t.ext=e.slice(s,a)}if(o>0)t.dir=e.slice(0,o-1);else if(i)t.dir="/";return t}var cc="/",lc=":",Fu=((e)=>(e.posix=e,e))({resolve:mn,normalize:ps,isAbsolute:ec,join:tc,relative:fs,_makeLong:nc,dirname:ic,basename:rc,extname:sc,format:oc,parse:ac,sep:cc,delimiter:lc,win32:null,posix:null});function uc(e){if(Dt(e))return[];switch(e.type){case"data_model":if(e.mode==="logical")return e.entities.map((t)=>t.ref);return e.tables.flatMap((t)=>t.columns.map((n)=>n.ref));case"api_operation":return[...e.common_response_refs??[],...Object.values(e.responses).map((t)=>t.error_ref)];case"permission_matrix":return e.actions.map((t)=>t.ref);case"acceptance_criteria":return e.scenarios.flatMap((t)=>[t.ref,...(t.cases??[]).map((n)=>n.requirement_ref)]);case"state_transitions":if(e.mode==="multi")return e.axes.flatMap((t)=>[...(t.creation_transitions??[]).flatMap((n)=>[n.ref,n.decision_ref]),...t.transitions.flatMap((n)=>[n.ref,n.decision_ref])]);return[...(e.creation_transitions??[]).flatMap((t)=>[t.ref,t.decision_ref]),...e.transitions.flatMap((t)=>[t.ref,t.decision_ref])];case"decision_table":return[];default:return e}}var ms=new WeakMap;function dc(e){let t=ms.get(e);if(t)return t;let n=uc(e);return ms.set(e,n),n}var gs=new WeakMap;function hs(e){let t=gs.get(e);if(t&&t.blocksRef===e.blocks)return[...t.result];let n=new Map;for(let r of e.blocks)for(let s of dc(r)){if(!s)continue;let o=Kn(s);if(o)n.set(s,o)}let i=[...n.values()];return gs.set(e,{blocksRef:e.blocks,result:i}),[...i]}function ys(e){let t=e.some((n)=>n.impact==="incomplete");return{impact:e.some((n)=>n.impact==="breaking")?"breaking":t?"incomplete":e.length?"impact":"unchanged",complete:!t,policyVersion:1,findings:e,approvals:[...new Set(e.filter((n)=>["invariant_removed","invariant_changed","permission_escalated","permission_grant_added","permission_condition_changed"].includes(n.reason)).map((n)=>n.reason))],unchecked:["markdown_prose","implementation","full_schema_compatibility",...new Set(e.filter((n)=>n.impact==="incomplete").map((n)=>n.reason))]}}function gn(e,t,n){let i=[],r=(l)=>new Map(l?.blocks.map((u,d)=>[u.id,{block:u,index:d}])),s=r(e?.validation.document),o=r(t?.validation.document);function a(l,u,d,f,k,m=t?"after":"before",p,y){let h=m==="after"?t:e,g=d&&(m==="after"?o:s).get(d),b=g&&h?.validation.spanMap?.get(`blocks.${g.index}`);i.push({...y?{trace:y}:{},impact:l,reason:u,blockId:d,example:f,test:k,side:m,file:h?.file??"",line:p??(b?b.start.line:void 0)})}for(let[l,u]of[["before",e],["after",t]]){if(!u)continue;let d=u.validation;if(!d.valid||!d.document){let f=d.diagnostics[0];a("incomplete","invalid_source",void 0,f?.code??l,"Fix the source and repeat the comparison",l,f?.span?.start.line)}if(d.tbdItems.length)a("incomplete","unresolved_tbd",void 0,d.tbdItems[0].path,"Resolve the unknown value and rerun",l,d.tbdItems[0]?.span?.start.line)}if(i.some((l)=>l.reason==="invalid_source"))return i;for(let[l,{block:u}]of s){let d=o.get(l)?.block;if(!d||d.type!==u.type){if(a("breaking","block_removed",l,u.type,"Verify existing references and callers","before"),u.type==="state_transitions"||u.type==="permission_matrix")for(let f of fn(u,null))a(f.impact,f.reason,l,f.example,"Verify the replacement for the approved rule","before")}}for(let[l,{block:u}]of o){let d=s.get(l)?.block;if(!d||d.type!==u.type){if(a("impact","block_added",l,u.type,"Exercise the new contract"),u.type==="permission_matrix")for(let f of fn(null,u))a(f.impact,f.reason,l,f.example,"Confirm the new grant with the owner of the resource");continue}if(d.type==="state_transitions"||d.type==="api_operation"||d.type==="permission_matrix")for(let f of fn(d,u)){let k=d.type==="permission_matrix"?"Review both conditions and test permitted and rejected users":d.type==="api_operation"?"Replay the old request and validate the new response against the previous schema":"Restore the approved protection or obtain approval for changing it";a(f.impact,f.reason,l,f.example,k,"after",void 0,f.trace)}if(d.type==="api_operation"&&u.type==="api_operation")for(let f of pc(d,u))a("breaking","api_contract_removed",l,f,"Replay the previous request and assert its response")}for(let l of n?.decisionTables??[]){let u=l.blockId,d=(f)=>f.map((k,m)=>`${l.conditionLabels[m]}=${k}`).join(", ");if(!l.comparable)a("incomplete",l.reason??"uncomparable",u,l.conditionLabels.join(", "),"Check the column mapping and the input domain");for(let f of l.newlyUncovered)a("breaking","coverage_lost",u,d(f.inputs),"Assert a result for this input");for(let f of l.addedConflicts)a("breaking","conflicting_rules",u,d(f.witness),"Check the hit policy for overlapping rows");for(let f of l.changedOutcomes)a("impact","outcome_changed",u,`${d(f.inputs)} · ${f.beforeOutcomes.join(", ")} → ${f.afterOutcomes.join(", ")}`,"Test this input and both sides of the boundary");for(let f of l.newlyCovered)a("impact","coverage_added",u,d(f.inputs),"Verify that the newly covered input is intended")}for(let l of n?.stateMachines??[]){let u=l.blockId;if(l.truncated)a("incomplete","state_space_truncated",u,l.blockTitle,"Increase the state limit and repeat");for(let d of l.newlyViolatedInvariants)a("breaking","invariant_violated",u,`${d.invariantId} · ${d.trace.map((f)=>f.event).join(" → ")}`,"Replay the trace and reject the forbidden state","after",void 0,d.trace);for(let d of l.newlyDeadlocked)a("breaking","deadlock",u,JSON.stringify(d),"Verify that an exit is reachable");for(let d of[...l.removedTransitions,...l.newlyUnreachableTransitions])a("breaking","transition_lost",u,d.key,"Replay the previous transition")}for(let l of n?.permissionMatrices??[])for(let u of l.changes){let d=u.beforeLevel==="allow"&&u.afterLevel!=="allow",f=u.afterLevel==="allow"&&u.beforeLevel!=="allow"||u.afterLevel==="conditional"&&(u.beforeLevel==="deny"||u.beforeLevel==null);a(d?"breaking":"impact",d?"permission_revoked":f?"permission_escalated":"permission_changed",l.blockId,`${u.roleId} · ${u.action} · ${u.beforeLevel??"—"} → ${u.afterLevel??"—"}`,"Test authorized and denied roles")}let c=new Set(i.map((l)=>l.blockId));for(let[l,{block:u}]of o){let d=s.get(l)?.block;if(!c.has(l)&&JSON.stringify(d)!==JSON.stringify(u))a("impact","definition_changed",l,u.type,"Review the changed definition and its consumers")}return i}function pc(e,t){let n=[];if(e.method!==t.method||e.path!==t.path)n.push(`${e.method} ${e.path} → ${t.method} ${t.path}`);for(let i of Object.keys(e.responses))if(!Object.hasOwn(t.responses,i))n.push(`Removed response ${i}`);for(let i of t.parameters??[])if(i.required&&!e.parameters?.some((r)=>r.name===i.name&&r.in===i.in&&r.required))n.push(`Required ${i.in} parameter ${i.name}`);if(t.request_body?.required&&!e.request_body?.required)n.push("Required request body");return n}function fc(e){return e.headerChanged||e.blockOrderChanged||e.blockChanges.length>0||e.tbdChanges.length>0}function mc(e){return e.decisionTables.length>0||e.stateMachines.length>0||e.permissionMatrices.length>0}function gc(e){let t=me(e.file),n=ve(e.source,{allowTbd:!0,filePath:e.file,specKey:e.implicitSpecKey}),i=t?we(e.source):void 0,r=i?.combinedSource??e.source,s=n.ast.header?.specKey??n.document?.spec_key??i?.frontmatterSpecKey??e.implicitSpecKey??(t?Jt(e.file):e.file.split(/[\\/]/).pop().replace(/\.jiku$/,""));return{file:e.file,source:e.source,compareSource:r,specKey:s,title:n.ast.header?.title??n.document?.title,document:n.document,validation:n}}function ai(e,t){function n(f){let k=new Map;for(let m of f){let p=gc(m),y=k.get(p.specKey);if(y)throw Error(`Duplicate spec_key "${p.specKey}" in ${y.file} and ${m.file}. Set a unique spec_key.`);k.set(p.specKey,p)}return k}let i=n(e),r=n(t),s=[...new Set([...i.keys(),...r.keys()])].sort(),o=[],a=[],c=new Set,l=new Set;for(let f of s){let k=i.get(f),m=r.get(f);if(!k&&m){a.push(...gn(void 0,m)),o.push({specKey:f,action:"added",afterFile:m.file,...m.title?{afterTitle:m.title}:{}}),c.add(f);continue}if(k&&!m){a.push(...gn(k)),o.push({specKey:f,action:"removed",beforeFile:k.file,...k.title?{beforeTitle:k.title}:{}}),c.add(f);continue}if(!k||!m)continue;let p=ri(k.compareSource,m.compareSource),y;if(k.document&&m.document){let g=us(k.document,m.document);if(mc(g))y=g}let h=gn(k,m,y);if(a.push(...h),fc(p)||y){if(!h.length)a.push({impact:"impact",file:m.file,side:"after",reason:"metadata_changed",example:f,test:"Verify page metadata and references"});o.push({specKey:f,action:"modified",beforeFile:k.file,afterFile:m.file,...k.title?{beforeTitle:k.title}:{},...m.title?{afterTitle:m.title}:{},semantic:p,...y?{behavior:y}:{}}),c.add(f);for(let g of p.blockChanges)l.add(`${f}#${g.id}`)}}let u=[],d=new Set;for(let f of r.values()){if(!f.document)continue;for(let k of hs(f.document)){if(k.key===f.specKey)continue;if(!c.has(k.key))continue;let p=o.find((b)=>b.specKey===k.key)?.action,y=k.anchor?.split(".")[0];if(!(p==="removed"||!k.anchor||(y?l.has(`${k.key}#${y}`):!1)))continue;let g=`${f.file}\x00${k.href}`;if(d.has(g))continue;d.add(g),u.push({fromFile:f.file,fromSpecKey:f.specKey,href:k.href,targetSpecKey:k.key,...k.anchor?{targetAnchor:k.anchor}:{}})}}return{version:1,hasChanges:o.length>0,pages:o,impactedReferences:u,review:ys(a)}}var hc={bg:"#ffffff",surface:"#f8fafc",surfaceMuted:"#f1f5f9",border:"#cbd5e1",borderStrong:"#64748b",text:"#0f172a",textMuted:"#475569",accent:"#1d4ed8",accentBg:"#eff6ff",accentBorder:"#93c5fd",added:"#059669",addedBg:"#ecfdf5",removed:"#dc2626",removedBg:"#fef2f2",deadlock:"#d97706",deadlockBg:"#fffbeb",invariant:"#dc2626",invariantBg:"#fee2e2",outcomeBg:"#f0fdf4",outcomeBorder:"#86efac",chipBg:"#e2e8f0"},yc={bg:"#0f172a",surface:"#1e293b",surfaceMuted:"#172033",border:"#334155",borderStrong:"#94a3b8",text:"#f8fafc",textMuted:"#94a3b8",accent:"#60a5fa",accentBg:"#1e3a5f",accentBorder:"#3b82f6",added:"#34d399",addedBg:"#064e3b",removed:"#f87171",removedBg:"#7f1d1d",deadlock:"#fbbf24",deadlockBg:"#78350f",invariant:"#f87171",invariantBg:"#7f1d1d",outcomeBg:"#052e16",outcomeBorder:"#15803d",chipBg:"#334155"};function kc(e="light"){return e==="dark"?yc:hc}function He(e){return e.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function hn(e,t=7.4){let n=0;for(let i of e)n+=i.charCodeAt(0)>127?t*1.75:t;return Math.ceil(n)}function ks(e,t){if(e.length<=t)return e;return`${e.slice(0,Math.max(1,t-1))}…`}function vs(e){let t=[e.event];if(e.guard)t.push(`[${e.guard}]`);else if(e.requires){let n=[];for(let[i,r]of Object.entries(e.requires.axes??{}))if(r.length>0)n.push(`${i}=${r.join("|")}`);for(let[i,r]of Object.entries(e.requires.flags??{}))n.push(r?i:`!${i}`);if(n.length>0)t.push(`[${n.join("&")}]`)}if(e.decisionOutcome)t.push(`?${e.decisionOutcome}`);if(e.allowedRoles&&e.allowedRoles.length>0)t.push(`@${e.allowedRoles.join(",")}`);if(e.setFlags&&Object.keys(e.setFlags).length>0){let n=Object.entries(e.setFlags).map(([i,r])=>`${i}=${r}`).join(",");t.push(`{${n}}`)}if(e.sync)t.push(`⇄${e.sync}`);return t.join(" ")}function vc(e,t){let c=t.some((S)=>S.from===null),l=c?76:0,u=new Map,d=new Map;for(let S of e)d.set(S.name,[]);for(let S of t)if(S.from!==null)d.get(S.from)?.push(S.to);let f=[];for(let S of e)if(S.isInitial||t.some((I)=>I.from===null&&I.to===S.name)){if(!u.has(S.name))u.set(S.name,0),f.push(S.name)}if(f.length===0&&e.length>0)u.set(e[0].name,0),f.push(e[0].name);while(f.length>0){let S=f.shift(),I=u.get(S)??0;for(let L of d.get(S)??[])if(!u.has(L))u.set(L,I+1),f.push(L)}let k=[...u.values()].reduce((S,I)=>Math.max(S,I),0);for(let S of e)if(!u.has(S.name))u.set(S.name,k+1);let m=new Map;for(let S of e){let I=u.get(S.name)??0,L=m.get(I)??[];L.push(S),m.set(I,L)}let p=[...m.values()].reduce((S,I)=>Math.max(S,I.length),1),y=Math.max(1,m.size),h=[...m.keys()].sort((S,I)=>S-I),g=new Map,b=88+p*44+Math.max(0,p-1)*78;for(let S=0;S<h.length;S+=1){let I=h[S],L=m.get(I)??[],G=L.length*44+Math.max(0,L.length-1)*78,U=(b-G)/2,Ie=48+l+S*298;for(let _e=0;_e<L.length;_e+=1){let _t=U+_e*122;g.set(L[_e].name,{x:Ie,y:_t,w:148,h:44})}}let T=96+l+y*148+Math.max(0,y-1)*150,B=60,E=b/2;return{positions:g,hasCreation:c,startX:B,startY:E,width:Math.max(360,T),height:Math.max(170,b+28)}}function bc(e,t,n,i,r){let s=vc(e.nodes,e.edges),o=n?34:0,a=s.width,c=s.height+o,l=[];if(l.push(`<g transform="translate(0, ${t})">`),n)l.push(`<rect x="8" y="4" width="${a-16}" height="${c-8}" rx="10" fill="${i.surface}" stroke="${i.border}" stroke-width="1.2"/>`),l.push(`<text x="24" y="25" font-size="13" font-weight="700" fill="${i.text}">${He(e.title)} <tspan font-weight="400" fill="${i.textMuted}">(#${He(e.id)})</tspan></text>`);if(l.push(`<g transform="translate(0, ${o})">`),s.hasCreation)l.push(`<circle cx="${s.startX}" cy="${s.startY}" r="8" fill="${i.accent}"/>`);let u=new Map,d=new Map,f=new Set;for(let m of e.edges){let p=`${m.from??"*"}->${m.to}`;if(u.set(p,(u.get(p)??0)+1),m.from!==null)f.add(`${m.from}->${m.to}`)}let k=[];for(let m of e.edges){let p=s.positions.get(m.to);if(!p)continue;let y=`${m.from??"*"}->${m.to}`,h=d.get(y)??0;d.set(y,h+1);let g=u.get(y)??1,b=m.kind==="added"?i.added:m.kind==="removed"?i.removed:m.kind==="violation"?i.invariant:i.borderStrong,T=m.kind==="added"?`${r}-arrow-added`:m.kind==="removed"?`${r}-arrow-removed`:m.kind==="violation"?`${r}-arrow-violation`:`${r}-arrow`,B=m.kind==="removed"?' stroke-dasharray="6 4"':m.kind==="violation"?' stroke-dasharray="6 3"':"",E=m.kind==="normal"?"1.6":"2.4",S=m.kind==="added"?"+ ":m.kind==="removed"?"- ":"",I=ks(`${S}${m.label}`,44),L=m.kind==="violation"?' data-violation="true"':"",G="",U=0,Ie=0;if(m.from===null){let W=s.startX+9,Se=s.startY,Je=p.x-4,St=p.y+p.h/2+(h-(g-1)/2)*14,wt=(W+Je)/2,Xe=(Se+St)/2+(h-(g-1)/2)*20;G=`M ${W} ${Se} Q ${wt} ${Xe} ${Je} ${St}`,U=wt,Ie=Math.min(Xe-8,p.y-12)}else if(m.from===m.to){let W=p.x+p.w/2,Se=p.y,Je=34+h*18;G=`M ${W-18} ${Se} C ${W-32} ${Se-Je}, ${W+32} ${Se-Je}, ${W+18} ${Se-3}`,U=W,Ie=Se-Je-4}else{let W=s.positions.get(m.from);if(!W)continue;let Se=W.x+W.w/2,Je=W.y+W.h/2,St=p.x+p.w/2,wt=p.y+p.h/2,Xe=St-Se,_n=wt-Je,ft=Math.abs(Xe)>=Math.abs(_n),Sn=ft?Xe>=0?W.x+W.w:W.x:Se,wn=ft?Je:_n>=0?W.y+W.h:W.y,$n=ft?Xe>=0?p.x-4:p.x+p.w+4:St,jn=ft?wt:_n>=0?p.y-4:p.y+p.h+4,Gs=f.has(`${m.to}->${m.from}`),Zs=(h-(g-1)/2)*32,xi=(Gs?Xe>=0?-24:24:0)+Zs,_i=(Sn+$n)/2,Si=(wn+jn)/2,wi=ft?_i:_i+xi,$i=ft?Si+xi:Si;G=`M ${Sn} ${wn} Q ${wi} ${$i} ${$n} ${jn}`,U=(Sn+2*wi+$n)/4,Ie=(wn+2*$i+jn)/4-6}l.push(`<path d="${G}" fill="none" stroke="${b}" stroke-width="${E}"${B}${L} marker-end="url(#${T})"/>`);let _e=Math.max(46,hn(I,6.2)+14),_t=m.kind==="added"?i.addedBg:m.kind==="removed"?i.removedBg:m.kind==="violation"?i.invariantBg:i.bg,Hs=m.kind==="added"?i.added:m.kind==="removed"?i.removed:m.kind==="violation"?i.invariant:i.border,bi=Math.max(14,Math.min(a-_e-14,Math.round(U-_e/2)));k.push(`<rect x="${bi}" y="${Math.round(Ie-11)}" width="${_e}" height="18" rx="9" fill="${_t}" stroke="${Hs}" stroke-width="1"/>`),k.push(`<text x="${Math.round(bi+_e/2)}" y="${Math.round(Ie+1)}" text-anchor="middle" font-size="10.5" font-weight="${m.kind==="normal"?"500":"700"}" fill="${m.kind==="normal"?i.text:b}">${He(I)}</text>`)}for(let m of e.nodes){let p=s.positions.get(m.name);if(!p)continue;let{surface:y,borderStrong:h}=i,g=1.6,b="";if(m.diffKind==="added")y=i.addedBg,h=i.added,g=2.2;else if(m.diffKind==="removed")y=i.removedBg,h=i.removed,b=' stroke-dasharray="5 3"',g=2;else if(m.isInitial)y=i.accentBg,h=i.accent,g=2;if(m.isDeadlock)y=i.deadlockBg,h=i.deadlock,g=2.6;if(m.isInvariantViolation)y=i.invariantBg,h=i.invariant,g=2.8;if(m.isTerminal)l.push(`<rect x="${p.x-4}" y="${p.y-4}" width="${p.w+8}" height="${p.h+8}" rx="12" fill="none" stroke="${h}" stroke-width="1.4"${b}/>`);if(l.push(`<rect x="${p.x}" y="${p.y}" width="${p.w}" height="${p.h}" rx="9" fill="${y}" stroke="${h}" stroke-width="${g}"${b}/>`),m.isInitial&&!s.hasCreation)l.push(`<circle cx="${p.x+14}" cy="${p.y+p.h/2}" r="4.5" fill="${i.accent}"/>`);let T=ks(m.name,18);if(l.push(`<text x="${p.x+p.w/2+(m.isInitial&&!s.hasCreation?5:0)}" y="${p.y+p.h/2+4}" text-anchor="middle" font-size="12.5" font-weight="600" fill="${i.text}">${He(T)}</text>`),m.isInvariantViolation)l.push(`<rect x="${p.x+p.w-68}" y="${p.y-10}" width="66" height="16" rx="8" fill="${i.invariant}"/>`,`<text x="${p.x+p.w-35}" y="${p.y+1}" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">INVARIANT</text>`);else if(m.isDeadlock)l.push(`<rect x="${p.x+p.w-66}" y="${p.y-10}" width="64" height="16" rx="8" fill="${i.deadlock}"/>`,`<text x="${p.x+p.w-34}" y="${p.y+1}" text-anchor="middle" font-size="9" font-weight="700" fill="#ffffff">DEADLOCK</text>`)}return l.push(...k),l.push("</g></g>"),{svg:l.join(""),width:a,height:c}}function xc(e,t,n,i,r,s){return[`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${e} ${t}" width="${e}" height="${t}" role="img" aria-label="${He(n)}" style="max-width:100%;height:auto;display:block;font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,sans-serif;background:${i.bg};border-radius:10px;">`,`<title>${He(n)}</title>`,"<defs>",`<marker id="${r}-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6.5" markerHeight="6.5" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${i.borderStrong}"/></marker>`,`<marker id="${r}-arrow-added" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${i.added}"/></marker>`,`<marker id="${r}-arrow-removed" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${i.removed}"/></marker>`,`<marker id="${r}-arrow-violation" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path d="M 0 1 L 10 5 L 0 9 z" fill="${i.invariant}"/></marker>`,"</defs>",`<rect x="0" y="0" width="${e}" height="${t}" rx="10" fill="${i.bg}" stroke="${i.border}" stroke-width="1"/>`,s,"</svg>"].join("")}function yn(e,t={}){let n=kc(t.theme),i=t.highlightIssues!==!1,r=cs(e),s=i?Pt(e):void 0,o=new Map,a=new Map,c=new Set;if(s){for(let g of s.deadlockSnapshots)for(let[b,T]of Object.entries(g)){if(!T)continue;let B=o.get(b)??new Set;B.add(T),o.set(b,B)}for(let g of s.invariantViolations){for(let[b,T]of Object.entries(g.snapshot)){if(!T)continue;let B=a.get(b)??new Set;B.add(T),a.set(b,B)}for(let b of g.trace){c.add(ci(b.axisId,b.from,b.to,b.event));let T=a.get(b.axisId)??new Set;T.add(b.to),a.set(b.axisId,T)}}}let l=`jiku-sm-${e.id.replace(/[^a-zA-Z0-9_-]/g,"_")}`,d=44,f=Math.max(420,hn(e.title,8.5)+120),k=[];for(let g of r.axes){let b=o.get(g.id)??new Set,T=a.get(g.id)??new Set,B=new Set(g.terminal),E={id:g.id,title:g.title,nodes:g.states.map((I)=>({name:I.name,isInitial:g.initial===I.name,isTerminal:B.has(I.name),diffKind:"normal",isDeadlock:b.has(I.name),isInvariantViolation:T.has(I.name)})),edges:[...g.creations.map((I)=>{let L=ci(g.id,null,I.to,I.event);return{from:null,to:I.to,label:vs(I),kind:c.has(L)?"violation":"normal"}}),...g.transitions.map((I)=>{let L=ci(g.id,I.from,I.to,I.event);return{from:I.from,to:I.to,label:vs(I),kind:c.has(L)?"violation":"normal"}})]},S=bc(E,d,r.multiAxis,n,l);k.push(S.svg),f=Math.max(f,S.width),d+=S.height+8}let m=s?.invariantViolations.length??0,p=m>0?` · ${m} violation${m===1?"":"s"}`:"",y=`#${e.id} · ${r.multiAxis?`${r.axes.length} axes`:"single-axis"}${p}`;f=Math.max(f,Math.ceil(hn(e.title,8.8)+hn(y,6.8)+64));let h=[`<text x="18" y="27" font-size="14" font-weight="700" fill="${n.text}">${He(e.title)}</text>`,`<text x="${f-18}" y="27" text-anchor="end" font-size="11" font-weight="${m>0?"700":"400"}" fill="${m>0?n.invariant:n.textMuted}">${He(y)}</text>`,`<line x1="12" y1="38" x2="${f-12}" y2="38" stroke="${n.border}" stroke-width="1"/>`].join("");return xc(f,Math.max(120,d+8),e.title,n,l,`${h}${k.join("")}`)}function ci(e,t,n,i){return`${e}\x00${t??"*"}\x00${n}\x00${i}`}function bs(e,t,n){let i=e.get(t);if(i)i.push(n);else e.set(t,[n])}function*xs(e){let t=0,n=new Map,i=new Map,r=new Set,s=[];for(let o of e.keys()){if(n.has(o))continue;let a=[],c=(l)=>{n.set(l,t),i.set(l,t),t+=1,s.push(l),r.add(l),a.push({node:l,neighbors:e.get(l)??[],cursor:0})};c(o);while(a.length>0){let l=a[a.length-1];if(!l)break;if(l.cursor<l.neighbors.length){let u=l.neighbors[l.cursor];if(l.cursor+=1,!u)continue;if(!n.has(u))c(u);else if(r.has(u)){let d=i.get(l.node)??0,f=n.get(u)??0;if(f<d)i.set(l.node,f)}}else{if(a.pop(),a.length>0){let u=a[a.length-1];if(u){let d=i.get(u.node)??0,f=i.get(l.node)??0;if(f<d)i.set(u.node,f)}}if(i.get(l.node)===n.get(l.node)){let u=[];while(s.length>0){let d=s.pop();if(!d)break;if(r.delete(d),u.push(d),d===l.node)break}yield u}}}}}function li(e,t,n="$",i){return K("schema.validate",{schema:e??null,value:t??null,rootPath:n,...i?{locale:i}:{}})}function ae(e,t,n,i,r){e.push({rule:n,blockId:t.id,blockTitle:t.title,blockType:t.type,...r!==void 0?{targetId:r}:{},message:i})}function _c(e,t){if(t==="ja")return e.message;let n=e.selection?.length?` (${e.selection.join(" / ")})`:"";if(e.status==="uncovered")return`Acceptance case #${e.caseId}${n} matched no rule in decision table #${e.targetBlockId}.`;if(e.status==="conflict"){let r=(e.matchedIndices??[]).map((s)=>`#${s+1}`).join(", ");return`Acceptance case #${e.caseId}${n} hit conflicting rules (${r}) in decision table #${e.targetBlockId}.`}let i=(e.actualOutcomes??[]).map((r)=>r.join(" / ")).join("; ");return`Acceptance case #${e.caseId}${n} expected "${e.expected}" but decision table #${e.targetBlockId} produced "${i}".`}function Sc(e,t,n,i,r){if(!n?.length)return;let s=new Set(i.flatMap((o)=>o.group?[o.group]:[]));for(let o of n)if(!s.has(o.id)){let a=r==="en"?`Group "${o.title}" (#${o.id}) in block "${t.title}" (#${t.id}) is not referenced by any item.`:`ブロック「${t.title}」(#${t.id}) のグループ「${o.title}」(${o.id}) はどの項目からも参照されていません。`;ae(e,t,"unused_group",a,o.id)}}function _s(e,t,n,i,r){let s=new Map;for(let{from:d,to:f}of n.transitions)bs(s,d,f);let o=new Set(n.terminal??[]),a=new Set([...n.initial?[n.initial]:[],...(n.creation_transitions??[]).map((d)=>d.to),...n.transitions.map((d)=>d.to)]),c=i?`（軸「${i}」）`:"",l=i?` (axis "${i}")`:"";for(let d of a)if(!s.has(d)&&!o.has(d)){let f=r==="en"?`State "${d}" in #${t.id}${l} has no outgoing transitions and is not declared terminal.`:`状態遷移「${t.title}」(#${t.id})${c} の状態「${d}」は出口遷移がなく terminal にも登録されていません。`;ae(e,t,"state_deadlock",f,d)}if(!o.size)return;let u=new Set(o);for(let d of xs(s)){if(d.some((m)=>u.has(m)||s.get(m)?.some((p)=>u.has(p)))){for(let m of d)u.add(m);continue}let[f]=d;if(f===void 0||d.length===1&&!s.get(f)?.includes(f))continue;d.sort();let k=r==="en"?`States (${d.join(", ")}) in #${t.id}${l} form a cycle that cannot reach any terminal state.`:`状態遷移「${t.title}」(#${t.id})${c} の状態「${d.join("」「")}」は循環し、どの終端状態にも到達できません。`;ae(e,t,"state_cycle_without_terminal",k,d[0])}}function ui(e,t,n,i,r){if(typeof n==="string"){for(let s of Ji(n)){let o=r==="en"?`Field '${i}' in block #${t.id} contains ${s.count} occurrence(s) of invisible character ${s.codePoint} (first at UTF-16 index ${s.index}).`:`ブロック (#${t.id}) の ${i} に不可視文字 ${Mi(s)}。エスケープ表記が実体の文字に置き換わっていないか確認してください。`;e.push({rule:"invisible_character",blockId:t.id,blockTitle:t.title,blockType:t.type,codePoint:s.codePoint,path:i,index:s.index,count:s.count,message:o})}return}if(Array.isArray(n)){n.forEach((s,o)=>{ui(e,t,s,`${i}[${o}]`,r)});return}if(n&&typeof n==="object")for(let[s,o]of Object.entries(n))ui(e,t,o,i?`${i}.${s}`:s,r)}function Ss(e,t){let n=t?.locale??"ja",i=n==="en",r=[];for(let o of e.blocks){switch(o.type){case"data_model":{if(o.mode==="physical")Sc(r,o,o.groups,o.tables,n);break}case"decision_table":{for(let a of Kt(o)){let c=i?`Rules #${a.rowA+1} and #${a.rowB+1} in #${o.id} overlap on (${a.witness.join(" / ")}) — ${a.policy==="unique"?"violates hit_policy = unique.":"produces conflicting outcomes (violates hit_policy = any)."}`:`判定表「${o.title}」(#${o.id}) のルール #${a.rowA+1} と #${a.rowB+1} が共通入力（${a.witness.join(" / ")}）で${a.policy==="unique"?"重複します（unique 違反）":"異なる結果を返します（any 違反）"}。`;ae(r,o,"decision_table_conflict",c,a.targetId)}for(let a of Lt(o).subsumedRules){let c=a.ruleIndex+1,l=a.subsumedBy.map((f)=>`#${f+1}`).join("・"),u=a.subsumedBy.map((f)=>`#${f+1}`).join(", "),d=i?a.subsumedBy.length===0?`Rule #${c} in #${o.id} has an unsatisfiable condition and can never match.`:`Rule #${c} in #${o.id} is completely subsumed by earlier rule(s) (${u}) and can never fire.`:a.subsumedBy.length===0?`判定表「${o.title}」(#${o.id}) のルール #${c} は条件が空集合のため一度も一致しません。`:`判定表「${o.title}」(#${o.id}) のルール #${c} は先行ルール（${l}）に完全に包含されるため一度も採用されません。`;ae(r,o,"decision_table_subsumed_rule",d,String(c))}if(o.condition_domains&&o.conditions.every((a)=>Boolean(o.condition_domains?.[a]))){let a=Nt(o);if(a.checked&&a.uncoveredCount>0){let c=a.sampleUncovered[0]?.join(" / ")??"",l=i?`${a.uncoveredCount} of ${a.totalCombinations} declared domain combination(s) in #${o.id} are uncovered (e.g. ${c}).`:`判定表「${o.title}」(#${o.id}) は宣言済みドメインの全 ${a.totalCombinations} 通りのうち ${a.uncoveredCount} 通りが未定義です（例: ${c}）。`;ae(r,o,"decision_table_gap",l,"gap")}else if(!a.checked&&a.totalCombinations>0){let c=i?`Decision table #${o.id} condition_domains (${a.totalCombinations}+ combinations) exceeded the completeness check limit.`:`判定表「${o.title}」(#${o.id}) の宣言済みドメイン組合せ数（${a.totalCombinations} 通り以上）が上限を超えたため網羅性検査を打ち切りました。`;ae(r,o,"decision_table_gap_truncated",c,"gap_truncated")}}break}case"state_transitions":{let a=(c)=>{let l=c.description??c.invariantId,u=c.trace.length>0?` via ${c.trace.map((f)=>f.event).join(" -> ")}`:" from the initial state",d=c.trace.length>0?`（経路: ${c.trace.map((f)=>f.event).join(" → ")}）`:"（初期状態）";switch(c.kind){case"precedence":return i?`Precedence invariant "${l}" (#${c.invariantId}) in #${o.id} is violated${u}.`:`状態遷移「${o.title}」(#${o.id}) の先行条件不変条件「${l}」(${c.invariantId}) が破られます${d}。`;case"eventually":return i?`Eventually invariant "${l}" (#${c.invariantId}) in #${o.id} cannot reach its target${u}.`:`状態遷移「${o.title}」(#${o.id}) の到達可能性不変条件「${l}」(${c.invariantId}) を満たせない状態に到達します${d}。`;case"irreversible":return i?`Irreversible invariant "${l}" (#${c.invariantId}) in #${o.id} is violated${u}.`:`状態遷移「${o.title}」(#${o.id}) の不可逆不変条件「${l}」(${c.invariantId}) が破られます${d}。`;default:return i?`Forbidden invariant "${l}" (#${c.invariantId}) in #${o.id} is reachable${u}.`:`状態遷移「${o.title}」(#${o.id}) の禁止状態不変条件「${l}」(${c.invariantId}) に到達します${d}。`}};if(o.mode==="single"){if(_s(r,o,o,void 0,n),o.invariants?.length){let c=Pt(o);for(let l of c.invariantViolations)ae(r,o,"state_invariant_violation",a(l),l.invariantId);if(c.truncated){let l=i?`State space exploration in #${o.id} reached the limit (${c.reachableStateCount} states).`:`状態遷移「${o.title}」(#${o.id}) の状態探索が上限（${c.reachableStateCount} 状態）に達したため探索を打ち切りました。`;ae(r,o,"state_space_truncated",l,"truncated")}}}else{let c=new Map(o.axes.map((u)=>[u.id,u.title]));for(let u of o.axes)_s(r,o,u,u.title,n);let l=Pt(o);if(!l.truncated)for(let u of l.unreachableTransitions){let d=c.get(u.axisId)??u.axisId,f=i?`Transition "${u.from??"*"} -> ${u.to} : ${u.event}" in #${o.id} (axis "${d}") is unreachable under requires.axes constraints.`:`状態遷移「${o.title}」(#${o.id})（軸「${d}」）の遷移「${u.from??"*"} -> ${u.to} : ${u.event}」は初期状態から requires.axes 制約を満たす経路で一度も発火できません。`;ae(r,o,"state_unreachable_transition",f,u.key)}else{let u=i?`State space exploration in #${o.id} reached the limit (${l.reachableStateCount} states).`:`状態遷移「${o.title}」(#${o.id}) の状態探索が上限（${l.reachableStateCount} 状態）に達したため探索を打ち切りました。`;ae(r,o,"state_space_truncated",u,"truncated")}for(let u of l.invariantViolations)ae(r,o,"state_invariant_violation",a(u),u.invariantId)}break}case"api_operation":{if(o.request_body)for(let[a,c]of Object.entries(o.request_body.content)){if(c.example===void 0)continue;let l=li(c.schema,c.example,"$",n);if(l.length>0){let u=i?`API #${o.id} request_body (${a}) example violates schema: ${l[0]}`:`API 操作「${o.title}」(#${o.id}) のリクエスト例（${a}）がスキーマに適合しません: ${l[0]}`;ae(r,o,"api_example_invalid",u,`request_body:${a}`)}}for(let[a,c]of Object.entries(o.responses)){if(!c.content)continue;for(let[l,u]of Object.entries(c.content)){if(u.example===void 0)continue;let d=li(u.schema,u.example,"$",n);if(d.length>0){let f=i?`API #${o.id} response ${a} (${l}) example violates schema: ${d[0]}`:`API 操作「${o.title}」(#${o.id}) の応答 ${a} 例（${l}）がスキーマに適合しません: ${d[0]}`;ae(r,o,"api_example_invalid",f,`response:${a}:${l}`)}}}break}default:break}ui(r,o,o,"",n)}if(e.spec_key){let o=new Map(e.blocks.flatMap((c)=>c.type==="acceptance_criteria"?[[c.id,c]]:[])),a=ls({spec_key:e.spec_key,blocks:e.blocks});for(let c of a.results){if(c.targetSpecKey!==e.spec_key||c.status==="pass"||c.status==="skipped")continue;let l=o.get(c.blockId);if(!l)continue;ae(r,l,"acceptance_case_mismatch",_c(c,n),c.caseId)}}if(e.blocks.some((o)=>o.type==="state_transitions"||o.type==="data_model"&&o.mode==="physical")){let o=new Map(e.blocks.map((c)=>[c.id,c])),a=os(e);for(let c of a.findings){let l=o.get(c.blockId);if(!l||l.type!=="state_transitions"&&l.type!=="data_model")continue;ae(r,l,c.rule,i?c.detail:c.detailJa,c.targetId)}}return r}function wc(e,t){let n=e.split(`
`),i=[],r=!t,s="",o=0,a,c=/^\[\[([A-Za-z_][A-Za-z0-9_-]*)\s+#([A-Za-z_][A-Za-z0-9_-]*)\s*\]\]/;for(let l=0;l<n.length;l+=1){let u=n[l],d=(u.endsWith("\r")?u.slice(0,-1):u).trim();if(t){if(!r){let k=/^(`{3,}|~{3,})\s*jiku(?:\s|$)/i.exec(d);if(k)r=!0,s=k[1][0],o=k[1].length;continue}if(d.length>=o&&d.startsWith(s.repeat(o))&&new RegExp(`^\\${s}{${o},}\\s*$`).test(d)){if(a)a.endLine=Math.max(a.startLine,l-1),i.push(a),a=void 0;r=!1;continue}}let f=c.exec(d);if(f){if(a)a.endLine=Math.max(a.startLine,l-1),i.push(a);a={blockType:f[1],blockId:f[2],startLine:l,endLine:l}}}if(a)a.endLine=Math.max(a.startLine,n.length-1),i.push(a);return i}function xe(e,t){let n=e[t]??"";return n.endsWith("\r")?n.slice(0,-1):n}function xt(e){let t=/^[ \t]*/.exec(e);return t?t[0]:""}function ws(e,t){if(t+1<e.length)return{range:{start:{line:t,character:0},end:{line:t+1,character:0}},newText:""};let n=xe(e,t).length;return{range:{start:{line:t,character:0},end:{line:t,character:n}},newText:""}}function $s(e){return e.replace(/\s+/g," ").trim()}function di(e){return/on axis '([^']+)'/.exec(e)?.[1]}function js(e,t,n,i){let r=$s(n),s,o;for(let a=t.startLine+1;a<=t.endLine;a+=1){let c=xe(e,a).trim(),l=/^\[axis\s+#([A-Za-z_][A-Za-z0-9_-]*)\]/.exec(c);if(l){s=l[1];continue}if(/^\[/.test(c)){s=void 0;continue}let u=c.includes("{")?c.slice(0,c.indexOf("{")):c;if($s(u)===r){if(!i||s===i)return a;if(o===void 0)o=a}}return o}function $c(e,t,n){if(n.action==="revoke_role_permission"){let s=/in #([A-Za-z_][A-Za-z0-9_-]*)/.exec(n.summary)?.[1],o=/^permissions\.([A-Za-z_][A-Za-z0-9_-]*)\s*=\s*deny$/.exec(n.snippet.trim());if(!s||!o)return[];let a=o[1],c=t.find((u)=>u.blockType==="permission_matrix"&&u.blockId===s);if(!c)return[];let l=new RegExp(`^permissions\\.${a}\\s*=\\s*(allow|conditional)\\b`);for(let u=c.startLine+1;u<=c.endLine;u+=1){let d=xe(e,u);if(l.test(d.trim()))return[{range:{start:{line:u,character:0},end:{line:u,character:d.length}},newText:`${xt(d)}permissions.${a} = deny`}]}return[]}let i=t.find((r)=>r.blockType===n.blockType&&r.blockId===n.blockId);if(!i)return[];if(n.action==="add_transition_guard"){let r=n.snippet.indexOf(" { ");if(r<0)return[];let s=n.snippet.slice(0,r).trim(),o=n.snippet.slice(r+3).trim().replace(/\}\s*$/,"").trim();if(!o)return[];let a=js(e,i,s,di(n.summary));if(a===void 0)return[];let c=xe(e,a),l=c.trim();if(l.includes("{")&&l.endsWith("}")){let u=c.lastIndexOf("}"),f=c.slice(c.indexOf("{")+1,u).trim().length>0?", ":" ";return[{range:{start:{line:a,character:u},end:{line:a,character:u}},newText:`${f}${o} `}]}return[{range:{start:{line:a,character:0},end:{line:a,character:c.length}},newText:`${xt(c)}${n.snippet}`}]}if(n.action==="add_escape_transition"){let r=di(n.summary),s=!r,o=i.startLine;for(let c=i.startLine+1;c<=i.endLine;c+=1){let l=xe(e,c).trim(),u=/^\[axis\s+#([A-Za-z_][A-Za-z0-9_-]*)\]/.exec(l);if(u){if(r){if(s)break;if(u[1]===r)s=!0,o=c;continue}}if(/^\[invariant\b/.test(l))break;if(s&&l.length>0)o=c}let a=xe(e,o);return[{range:{start:{line:o,character:a.length},end:{line:o,character:a.length}},newText:`
${xt(a)}${n.snippet}`}]}if(n.action==="remove_transition"){let r=n.snippet.split(`
`),s=r[0]?.trim()??"",o="// Remove transition:";if(!s.startsWith("// Remove transition:"))return[];let a=s.slice(21).trim(),c=di(n.summary),l=js(e,i,a,c);if(l===void 0)return[];let u=[ws(e,l)],d=r[1]?.trim()??"",f=/^terminal\s*=\s*\[\.\.\.,\s*([A-Za-z_][A-Za-z0-9_-]*)\]$/.exec(d);if(f){let k=f[1],m;for(let p=i.startLine+1;p<=i.endLine;p+=1){let y=xe(e,p),h=y.trim(),g=/^\[axis\s+#([A-Za-z_][A-Za-z0-9_-]*)\]/.exec(h);if(g){m=g[1];continue}if(c&&m!==c)continue;if(/^terminal\s*=\s*\[/.test(h)&&y.includes("]")){let b=y.lastIndexOf("]"),T=y.indexOf("["),B=y.slice(T+1,b).trim();if(!B.split(",").some((S)=>S.trim()===k))u.push({range:{start:{line:p,character:b},end:{line:p,character:b}},newText:B.length>0?`, ${k}`:k});break}}}return u}if(n.action==="add_decision_rule"){let r;for(let o=i.startLine+1;o<=i.endLine;o+=1){let a=xe(e,o).trim();if(a.startsWith("|")&&a.endsWith("|"))r=o}if(r===void 0)return[];let s=xe(e,r);return[{range:{start:{line:r,character:s.length},end:{line:r,character:s.length}},newText:`
${xt(s)}${n.snippet}`}]}if(n.action==="narrow_decision_rule"){for(let s=i.startLine+1;s<=i.endLine;s+=1){let o=xe(e,s);if(/^hit_policy\s*=/.test(o.trim()))return[{range:{start:{line:s,character:0},end:{line:s,character:o.length}},newText:`${xt(o)}hit_policy = first`}]}let r=xe(e,i.startLine);return[{range:{start:{line:i.startLine,character:r.length},end:{line:i.startLine,character:r.length}},newText:`
${xt(r)}hit_policy = first`}]}if(n.action==="remove_subsumed_rule"){let r=Number.parseInt(n.targetId,10);if(!Number.isFinite(r)||r<1)return[];let s=!1,o=0;for(let a=i.startLine+1;a<=i.endLine;a+=1){let c=xe(e,a).trim();if(!(c.startsWith("|")&&c.endsWith("|")))continue;if(!s){if(c.includes("---")&&c.includes("=>"))s=!0;continue}if(o+=1,o===r)return[ws(e,a)]}return[]}return[]}function pi(e,t,n){let i=e.split(`
`),r=wc(e,t),s=$c(i,r,n);if(s.length===0)return null;let o=[],a=0;for(let d=0;d<i.length;d+=1)o.push(a),a+=(i[d]?.length??0)+1;let c=(d)=>{if(d.line>=o.length)return e.length;let f=o[Math.max(0,d.line)]??0,k=i[d.line]?.length??0;return f+Math.min(Math.max(0,d.character),k)},l=s.map((d)=>({start:c(d.range.start),end:c(d.range.end),newText:d.newText})).sort((d,f)=>f.start-d.start||f.end-d.end),u=e;for(let d of l)u=u.slice(0,d.start)+d.newText+u.slice(d.end);return u}function Ge(e){return structuredClone(e)}function Ze(e){let t=e?.trim();if(!t)return;if(t.startsWith("&")&&t.length>1){let n=t.slice(1);return n.startsWith("#")?t:`spec://${n}`}return t}function Vt(e){if(!e)return;let t=[...new Set(e.map((n)=>n.trim()).filter(Boolean))];return t.length>0?t:void 0}function Is(e){if(!e)return;let t={};for(let[n,i]of Object.entries(e)){let r=Vt(i);if(r)t[n]=r}return Object.keys(t).length>0?t:void 0}function fi(e){if(!e)return;return Object.keys(e).length>0?{...e}:void 0}function pt(e,t){if(!e)return;let n={};if(t){let r=Is(e.axes);if(r)n.axes=r}else{let r=Vt(e.states);if(r)n.states=r}let i=fi(e.flags);if(i)n.flags=i;return Object.keys(n).length>0?n:void 0}function jc(e,t){let n=Ge(e);switch(t.type){case"dt_set_hit_policy":return n.hit_policy=t.hitPolicy,n;case"dt_set_condition_header":{if(t.colIndex<0||t.colIndex>=n.conditions.length)return n;let i=n.conditions[t.colIndex],r=t.header.trim()||i;if(n.conditions[t.colIndex]=r,n.condition_domains&&i!==r&&i in n.condition_domains){let s=n.condition_domains[i];delete n.condition_domains[i],n.condition_domains[r]=s}return n}case"dt_set_outcome_header":{let i=n.outcome_columns?.length??n.rules[0]?.outcomes.length??1;if(t.colIndex<0||t.colIndex>=i)return n;let r=n.outcome_columns?[...n.outcome_columns]:Array.from({length:i},(s,o)=>i===1?"Outcome":`Outcome ${o+1}`);return r[t.colIndex]=t.header.trim()||r[t.colIndex],n.outcome_columns=r,n}case"dt_set_condition_domain":{let i=t.values?Vt(t.values):void 0;if(!i){if(n.condition_domains){if(delete n.condition_domains[t.column],Object.keys(n.condition_domains).length===0)delete n.condition_domains}return n}return n.condition_domains={...n.condition_domains??{},[t.column]:i},n}case"dt_add_condition_column":{let i=t.header.trim()||`condition_${n.conditions.length+1}`;n.conditions.push(i);let r=t.defaultValue??"*";for(let s of n.rules)s.values.push(r);return n}case"dt_remove_condition_column":{if(n.conditions.length<=1||t.colIndex<0||t.colIndex>=n.conditions.length)return n;let[i]=n.conditions.splice(t.colIndex,1);for(let r of n.rules)r.values.splice(t.colIndex,1);if(i&&n.condition_domains&&i in n.condition_domains){if(delete n.condition_domains[i],Object.keys(n.condition_domains).length===0)delete n.condition_domains}return n}case"dt_add_outcome_column":{let i=n.outcome_columns?.length??n.rules[0]?.outcomes.length??1,r=n.outcome_columns?[...n.outcome_columns]:Array.from({length:i},(o,a)=>i===1?"Outcome":`Outcome ${a+1}`);r.push(t.header.trim()||`Outcome ${r.length+1}`),n.outcome_columns=r;let s=t.defaultValue??"";for(let o of n.rules)o.outcomes.push(s);return n}case"dt_remove_outcome_column":{let i=n.outcome_columns?.length??n.rules[0]?.outcomes.length??1;if(i<=1||t.colIndex<0||t.colIndex>=i)return n;if(n.outcome_columns){if(n.outcome_columns.splice(t.colIndex,1),n.outcome_columns.length===0)delete n.outcome_columns}for(let r of n.rules)r.outcomes.splice(t.colIndex,1);return n}case"dt_set_cell":{let i=n.rules[t.rowIndex];if(!i||t.colIndex<0||t.colIndex>=n.conditions.length)return n;return i.values[t.colIndex]=Array.isArray(t.value)?t.value.map((r)=>r.trim()).filter(Boolean):t.value.trim(),n}case"dt_set_outcome":{let i=n.rules[t.rowIndex];if(!i||t.colIndex<0||t.colIndex>=i.outcomes.length)return n;return i.outcomes[t.colIndex]=t.value.trim(),n}case"dt_set_rule_reason":{let i=n.rules[t.rowIndex];if(!i)return n;let r=t.reason?.trim();if(r)i.reason=r;else delete i.reason;return n}case"dt_add_rule":{let i=n.outcome_columns?.length??n.rules[0]?.outcomes.length??1,r=Array.from({length:n.conditions.length},(a,c)=>t.values?.[c]??"*"),s=Array.from({length:i},(a,c)=>t.outcomes?.[c]??"TBD"),o={values:r,outcomes:s,...t.reason?.trim()?{reason:t.reason.trim()}:{}};if(t.insertAt!==void 0&&t.insertAt>=0&&t.insertAt<=n.rules.length)n.rules.splice(t.insertAt,0,o);else n.rules.push(o);return n}case"dt_remove_rule":{if(n.rules.length<=1||t.rowIndex<0||t.rowIndex>=n.rules.length)return n;return n.rules.splice(t.rowIndex,1),n}case"dt_move_rule":{if(t.fromIndex<0||t.fromIndex>=n.rules.length||t.toIndex<0||t.toIndex>=n.rules.length||t.fromIndex===t.toIndex)return n;let[i]=n.rules.splice(t.fromIndex,1);if(i)n.rules.splice(t.toIndex,0,i);return n}default:return n}}function Ic(e,t,n){if(t.from!==void 0&&t.from.trim())e.from=t.from.trim();if(t.to!==void 0&&t.to.trim())e.to=t.to.trim();if(t.event!==void 0&&t.event.trim())e.event=t.event.trim();if(t.guard!==void 0){let i=t.guard?.trim();if(i)e.guard=i;else delete e.guard}if(t.requiresAxes!==void 0||t.requiresFlags!==void 0){let r={...e.requires??{}};if(n&&t.requiresAxes!==void 0){let s=t.requiresAxes?Is(t.requiresAxes):void 0;if(s)r.axes=s;else delete r.axes}if(t.requiresFlags!==void 0){let s=t.requiresFlags?fi(t.requiresFlags):void 0;if(s)r.flags=s;else delete r.flags}if(Object.keys(r).length>0)e.requires=r;else delete e.requires}if(t.setFlags!==void 0){let i=t.setFlags?fi(t.setFlags):void 0;if(i)e.set_flags=i;else delete e.set_flags}if(n&&t.sync!==void 0){let i=t.sync?.trim();if(i)e.sync=i;else delete e.sync}if(t.decisionRef!==void 0){let i=Ze(t.decisionRef??void 0);if(i)e.decision_ref=i;else delete e.decision_ref,delete e.decision_outcome}if(t.decisionOutcome!==void 0){let i=t.decisionOutcome?.trim();if(i&&e.decision_ref)e.decision_outcome=i;else delete e.decision_outcome}if(t.allowedRoles!==void 0){let i=t.allowedRoles?Vt(t.allowedRoles):void 0;if(i)e.allowed_roles=i;else delete e.allowed_roles}}function Ec(e,t){let n=Ge(e),i=n.mode==="multi",r=(s)=>{if(n.mode!=="multi")return;return(s?n.axes.find((o)=>o.id===s):n.axes[0])??n.axes[0]};switch(t.type){case"st_set_initial":{let s=n.mode==="multi"?r(t.axisId):n;if(!s)return n;let o=t.state?.trim();if(o)s.initial=o;else delete s.initial;return n}case"st_toggle_terminal":{let s=n.mode==="multi"?r(t.axisId):n;if(!s)return n;let o=t.state.trim();if(!o)return n;let a=new Set(s.terminal??[]);if(a.has(o))a.delete(o);else a.add(o);if(a.size>0)s.terminal=[...a];else delete s.terminal;return n}case"st_add_transition":{let s=n.mode==="multi"?r(t.axisId):n;if(!s)return n;let o={from:t.from.trim(),to:t.to.trim(),event:t.event.trim()};if(t.guard?.trim())o.guard=t.guard.trim();let a=Ze(t.decisionRef);if(a){if(o.decision_ref=a,t.decisionOutcome?.trim())o.decision_outcome=t.decisionOutcome.trim()}let c=Vt(t.allowedRoles);if(c)o.allowed_roles=c;return s.transitions.push(o),n}case"st_update_transition":{let s=n.mode==="multi"?r(t.axisId):n;if(!s)return n;let o=s.transitions[t.index];if(!o)return n;return Ic(o,t.patch,i),n}case"st_remove_transition":{let s=n.mode==="multi"?r(t.axisId):n;if(!s||s.transitions.length<=1)return n;if(t.index<0||t.index>=s.transitions.length)return n;return s.transitions.splice(t.index,1),n}case"st_upsert_invariant":{let s={id:t.invariant.id.trim(),...t.invariant.description?.trim()?{description:t.invariant.description.trim()}:{}};if(t.invariant.kind==="forbid"){let c=pt(t.invariant.forbid,i);if(!c)return n;s.forbid=c}else if(t.invariant.kind==="precedence"){let c=pt(t.invariant.precedence?.target,i),l=pt(t.invariant.precedence?.requires,i);if(!c||!l)return n;s.precedence={target:c,requires:l}}else if(t.invariant.kind==="eventually"){let c=pt(t.invariant.eventually?.from,i),l=pt(t.invariant.eventually?.target,i);if(!c||!l)return n;s.eventually={from:c,target:l}}else if(t.invariant.kind==="irreversible"){let c=pt(t.invariant.irreversible?.when,i);if(!c)return n;let l=pt(t.invariant.irreversible?.forbid_after,i);s.irreversible=l?{when:c,forbid_after:l}:{when:c}}let o=[...n.invariants??[]],a=o.findIndex((c)=>c.id===s.id);if(a>=0)o[a]=s;else o.push(s);return n.invariants=o,n}case"st_remove_invariant":{if(!n.invariants)return n;let s=n.invariants.filter((o)=>o.id!==t.invariantId);if(s.length>0)n.invariants=s;else delete n.invariants;return n}case"st_add_flag":{let s=t.id.trim();if(!s)return n;let o=[...n.flags??[]];if(o.some((a)=>a.id===s))return n;return o.push({id:s,title:t.label.trim()||s,default:t.defaultValue??!1}),n.flags=o,n}case"st_remove_flag":{if(!n.flags)return n;let s=n.flags.filter((o)=>o.id!==t.id);if(s.length>0)n.flags=s;else delete n.flags;return n}default:return n}}function Rc(e,t){let n=Ge(e);switch(t.type){case"pm_set_permission":{let i=n.actions[t.actionIndex];if(!i)return n;if(i.permissions[t.roleId]=t.level,t.level==="conditional"){let r=t.condition?.trim();if(r)i.condition=r;else if(!i.condition&&!i.role_conditions?.[t.roleId])i.condition="Conditional access rule"}return n}case"pm_add_role":{let i=t.id.trim();if(!i||n.roles.some((s)=>s.id===i))return n;n.roles.push({id:i,title:t.title.trim()||i,...t.description?.trim()?{description:t.description.trim()}:{}});let r=t.defaultLevel??"deny";for(let s of n.actions)s.permissions[i]=r;return n}case"pm_update_role":{let i=n.roles.find((r)=>r.id===t.roleId);if(!i)return n;if(t.title!==void 0&&t.title.trim())i.title=t.title.trim();if(t.description!==void 0){let r=t.description?.trim();if(r)i.description=r;else delete i.description}return n}case"pm_remove_role":{if(n.roles.length<=1)return n;n.roles=n.roles.filter((i)=>i.id!==t.roleId);for(let i of n.actions)if(delete i.permissions[t.roleId],i.role_conditions){if(delete i.role_conditions[t.roleId],Object.keys(i.role_conditions).length===0)delete i.role_conditions}return n}case"pm_add_action":{let i={},r=t.defaultLevel??"deny";for(let o of n.roles)i[o.id]=r;let s=Ze(t.ref);return n.actions.push({action:t.action.trim()||`action_${n.actions.length+1}`,permissions:i,...t.resource?.trim()?{resource:t.resource.trim()}:{},...s?{ref:s}:{}}),n}case"pm_update_action":{let i=n.actions[t.actionIndex];if(!i)return n;if(t.patch.action!==void 0&&t.patch.action.trim())i.action=t.patch.action.trim();if(t.patch.resource!==void 0){let r=t.patch.resource?.trim();if(r)i.resource=r;else delete i.resource}if(t.patch.condition!==void 0){let r=t.patch.condition?.trim();if(r)i.condition=r;else delete i.condition}if(t.patch.ref!==void 0){let r=Ze(t.patch.ref??void 0);if(r)i.ref=r;else delete i.ref}return n}case"pm_remove_action":{if(n.actions.length<=1||t.actionIndex<0||t.actionIndex>=n.actions.length)return n;return n.actions.splice(t.actionIndex,1),n}default:return n}}function Tc(e,t){let n=Ge(e);switch(t.type){case"ac_add_scenario":{let i=Ze(t.ref);return n.scenarios.push({title:t.title.trim()||`Scenario ${n.scenarios.length+1}`,given:t.given.trim()||"Given precondition",when:t.when.trim()||"When action occurs",then:t.then.trim()||"Then expected outcome holds",...i?{ref:i}:{}}),n}case"ac_update_scenario":{let i=n.scenarios[t.scenarioIndex];if(!i)return n;if(t.patch.title!==void 0&&t.patch.title.trim())i.title=t.patch.title.trim();if(t.patch.given!==void 0&&t.patch.given.trim())i.given=t.patch.given.trim();if(t.patch.when!==void 0&&t.patch.when.trim())i.when=t.patch.when.trim();if(t.patch.then!==void 0&&t.patch.then.trim())i.then=t.patch.then.trim();if(t.patch.ref!==void 0){let r=Ze(t.patch.ref??void 0);if(r)i.ref=r;else delete i.ref}return n}case"ac_remove_scenario":{if(n.scenarios.length<=1||t.scenarioIndex<0||t.scenarioIndex>=n.scenarios.length)return n;return n.scenarios.splice(t.scenarioIndex,1),n}case"ac_add_case":{let i=n.scenarios[t.scenarioIndex];if(!i)return n;let r=[...i.cases??[]],s=Ze(t.requirementRef);return r.push({id:t.id.trim()||`AC-${r.length+1}`,inputs:t.inputs.map((o)=>({name:o.name.trim(),value:o.value})),expected:t.expected.trim(),...s?{requirement_ref:s}:{}}),i.cases=r,n}case"ac_update_case":{let r=n.scenarios[t.scenarioIndex]?.cases?.[t.caseIndex];if(!r)return n;if(t.patch.id!==void 0&&t.patch.id.trim())r.id=t.patch.id.trim();if(t.patch.inputs!==void 0)r.inputs=t.patch.inputs.map((s)=>({name:s.name.trim(),value:s.value}));if(t.patch.expected!==void 0)r.expected=t.patch.expected.trim();if(t.patch.requirementRef!==void 0){let s=Ze(t.patch.requirementRef??void 0);if(s)r.requirement_ref=s;else delete r.requirement_ref}return n}case"ac_remove_case":{let i=n.scenarios[t.scenarioIndex];if(!i?.cases||t.caseIndex<0||t.caseIndex>=i.cases.length)return n;if(i.cases.splice(t.caseIndex,1),i.cases.length===0)delete i.cases;return n}default:return n}}function mi(e,t){if(t.type==="replace_block")return Ge(t.block);if(t.type==="set_title"){let n=Ge(e),i=t.title.trim();if(i)n.title=i;return n}if(t.type==="set_description"){let n=Ge(e),i=t.description?.trim();if(i)n.description=i;else delete n.description;return n}switch(e.type){case"decision_table":return jc(e,t);case"state_transitions":return Ec(e,t);case"permission_matrix":return Rc(e,t);case"acceptance_criteria":return Tc(e,t);default:return Ge(e)}}function Ce(e,t){let n=`&${t}#`;switch(e.kind){case"ref":if(e.value.startsWith(n))e.value=`&#${e.value.slice(n.length)}`;return;case"list":case"tuple":for(let i of e.items)Ce(i,t);return;case"object":for(let i of e.entries)Ce(i.value,t);return;case"predicate":Ce(e.value,t);return;default:return}}function Dc(e,t){let n=(i)=>{if(i.kind==="property")Ce(i.value,t);else if(i.kind==="edge"){if(i.attrs)Ce(i.attrs,t)}else if(i.kind==="pipe_row"){for(let r of i.cells)Ce(r,t);for(let r of i.outcomes??[])Ce(r,t);if(i.attrs)Ce(i.attrs,t)}};if(e.attrs)Ce(e.attrs,t);for(let i of e.statements)n(i);for(let i of e.sections){if(i.attrs)Ce(i.attrs,t);for(let r of i.statements)n(r)}}function kn(e,t="BLOCK-EDIT",n,i,r){let s=r?[...r.filter((a)=>a.id!==e.id),e]:[e],o={version:1,spec_key:t,title:n??e.title,blocks:s};return Me(dt(o,i))}function Es(e,t){let n=e.trim(),r=/^\s*(?:\/\/[^\n]*\n)*\s*\[spec\s+/.test(n)?n:`[spec ${t?.specKey??"BLOCK-EDIT"}] ${JSON.stringify(t?.title??"Block")}
version = 1

${n}
`,s=ve(r,{allowTbd:!0,...t?.registry?{registry:t.registry}:{}});return{block:s.document?.blocks[0],diagnostics:s.diagnostics}}function Rs(e,t,n,i){let r=i?.filePath!==void 0&&me(i.filePath)||et(e),s=ve(e,{allowTbd:!0,...i?.filePath?{filePath:i.filePath}:{},...i?.specKey?{specKey:i.specKey}:{},...i?.registry?{registry:i.registry}:{}}),o=s.document??i?.baseDocument;if(!o)throw Error(`Cannot replace block #${t}: source failed validation (${s.diagnostics[0]?.message??"invalid source"})`);let a=o.blocks.findIndex((p)=>p.id===t);if(a<0)throw Error(`Block #${t} not found in document ${o.spec_key}`);let c=[...o.blocks];c[a]=n;let l={...o,blocks:c};if(!r){let p=dt(l,i?.registry);if(s.ast)Qe(s.ast,p);return Me(p)}let u=we(e);if(!u.hasJiku)return Ot(n,{registry:i?.registry});let f=dt(l,i?.registry).blocks[a];if(!f)return e;if(s.ast?.header===void 0)Dc(f,l.spec_key);let m=u.fences.map((p)=>{let y=Ke(p.rawBody),h=y.ast.blocks.findIndex((T)=>T.id===t);if(h<0)return p.rawBody;let g=y.ast.blocks[h],b={...y.ast,blocks:y.ast.blocks.map((T,B)=>B===h?f:T)};if(Qe({header:y.ast.header,properties:y.ast.properties,blocks:[g]},{header:b.header,properties:b.properties,blocks:[f]}),b.header||b.properties.length>0)return Me(b).replace(/\n$/,"");return b.blocks.map((T)=>gt(T)).join(`

`)});return ht(e,u.fences,m)}function gi(e,t){let n=t?.allowTbd??!0,i=t?.locale??"en",r=ve(e,{allowTbd:n,...t?.filePath?{filePath:t.filePath}:{},...t?.specKey?{specKey:t.specKey}:{},...t?.registry?{registry:t.registry}:{}}),s=r.document?Ss(r.document,{locale:i}):[],o=as(e,{allowTbd:n,...t?.filePath?{filename:t.filePath}:{}}),a=[];if(r.document)try{a=oi(r.document,t?.relatedDocs??[]).repairs}catch{a=[]}let c;if(t?.baselineSource!==void 0)try{let l=t.filePath??"spec.jiku";c=ai([{file:l,source:t.baselineSource,...t.specKey?{implicitSpecKey:t.specKey}:{}}],[{file:l,source:e,...t.specKey?{implicitSpecKey:t.specKey}:{}}])}catch{c=void 0}return{valid:r.valid,source:e,document:r.document,diagnostics:r.diagnostics,warnings:s,certificate:o,repairs:a,...c?{behaviorDiff:c}:{}}}function Ac(e,t){let n=t?.specKey??"BLOCK-EDIT",i=kn(e,n,t?.title??e.title,t?.registry,t?.siblingBlocks),r=gi(i,{...t,specKey:n}),s=Ot(e,{registry:t?.registry});return{...r,block:r.document?.blocks.find((o)=>o.id===e.id)??e,blockSource:s}}function Cc(e,t,n){let i=n?.filePath!==void 0&&me(n.filePath)||et(e);return pi(e,i,t)}function Jc(e,t,n){let i=kn(e,n?.specKey??"BLOCK-EDIT",e.title,n?.registry,n?.siblingBlocks),r=pi(i,!1,t);if(!r)return null;let s=ve(r,{allowTbd:!0,...n?.registry?{registry:n.registry}:{}});return s.document?.blocks.find((o)=>o.id===e.id)??s.document?.blocks[0]??null}function Ts(e,t){let n=structuredClone(e),i=kn(n,t?.specKey??"BLOCK-EDIT",t?.title??n.title,t?.registry,t?.siblingBlocks),r=structuredClone(e),s=[],o=[],a=new Set,c=(f)=>{let k=Ac(r,{...t,baselineSource:t?.baselineSource??i}),m=k.source!==i;return{...k,valid:f?.some((p)=>p.severity==="error")?!1:k.valid,diagnostics:f?[...f,...k.diagnostics]:k.diagnostics,dirty:m,canUndo:s.length>0,canRedo:o.length>0}},l=c(),u=(f)=>{l=f;for(let k of a)k(l);return l},d=(f)=>{if(s.push(structuredClone(r)),s.length>100)s.shift();return o=[],r=f,u(c())};return{getState:()=>l,dispatch(f){let k=mi(r,f);return d(k)},replaceFromText(f){let k=Es(f,{specKey:t?.specKey,title:r.title,registry:t?.registry});if(!k.block)return u(c(k.diagnostics));return d(k.block)},applyRepair(f){let k=l.repairs.find((p)=>p.id===f);if(!k)return l;let m=Jc(r,k,{specKey:t?.specKey,registry:t?.registry,siblingBlocks:t?.siblingBlocks});if(!m)return l;return d(m)},undo(){let f=s.pop();if(!f)return l;return o.push(structuredClone(r)),r=f,u(c())},redo(){let f=o.pop();if(!f)return l;return s.push(structuredClone(r)),r=f,u(c())},reset(){return s=[],o=[],r=structuredClone(n),u(c())},markSaved(){return n=structuredClone(r),i=l.source,u(c())},subscribe(f){return a.add(f),()=>{a.delete(f)}}}}function Ds(e,t){let n=e,i=e,r=[],s=[],o=new Set,a=gi(i,{...t,baselineSource:t?.baselineSource??n}),c=a.document,l=a.document?.blocks[0]?.id??null,u=(m)=>{let p=gi(i,{...t,baselineSource:t?.baselineSource??n});if(p.document)c=p.document;else if(m)c=m;else c=void 0;let h=(p.document??c)?.blocks??[];if(l&&!h.some((g)=>g.id===l))l=h[0]?.id??null;else if(!l&&h[0])l=h[0].id;return{...p,...!p.document&&c?{draftDocument:c}:{},selectedBlockId:l,dirty:i!==n,canUndo:r.length>0,canRedo:s.length>0}},d=u(c),f=(m)=>{d=m;for(let p of o)p(d);return d},k=(m,p)=>{if(m===i)return d;if(r.push({source:i,draftDocument:c}),r.length>100)r.shift();return s=[],i=m,f(u(p))};return{getState:()=>d,selectBlock(m){return l=m,f({...d,selectedBlockId:l})},dispatchBlockOp(m,p){let y=d.document??d.draftDocument,h=y?.blocks.findIndex((E)=>E.id===m)??-1;if(!y||h<0)return d;let g=y.blocks[h],b=mi(g,p),T={...y,blocks:y.blocks.map((E,S)=>S===h?b:E)},B=Rs(i,m,b,{filePath:t?.filePath,specKey:t?.specKey,registry:t?.registry,baseDocument:y});return k(B,T)},setSource(m){return k(m)},format(){try{let m=si(i,{...t?.filePath?{filePath:t.filePath}:{},...t?.specKey?{specKey:t.specKey}:{},...t?.registry?{registry:t.registry}:{}});return k(m)}catch{return d}},applyRepair(m){let p=d.repairs.find((h)=>h.id===m);if(!p)return d;let y=Cc(i,p,{filePath:t?.filePath});if(!y)return d;return k(y)},undo(){let m=r.pop();if(!m)return d;return s.push({source:i,draftDocument:c}),i=m.source,f(u(m.draftDocument))},redo(){let m=s.pop();if(!m)return d;return r.push({source:i,draftDocument:c}),i=m.source,f(u(m.draftDocument))},reset(){return r=[],s=[],i=n,f(u())},markSaved(){return n=i,f(u(c))},subscribe(m){return o.add(m),()=>{o.delete(m)}}}}var Pe='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M4.5 4.5l7 7M11.5 4.5l-7 7"/></svg>',Mc='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 10l4-4 4 4"/></svg>',Bc='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 6l4 4 4-4"/></svg>',Ne='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" aria-hidden="true"><path d="M8 3.5v9M3.5 8h9"/></svg>',As='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4.5 6.5H10a3 3 0 110 6H7.5"/><path d="M6.5 4L4 6.5 6.5 9"/></svg>',Cs='<svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M11.5 6.5H6a3 3 0 100 6h2.5"/><path d="M9.5 4L12 6.5 9.5 9"/></svg>';function w(e){return e.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;").replaceAll("'","&#39;")}function Oc(e){if(e===void 0)return"";return Array.isArray(e)?e.join(", "):String(e)}function vn(e,t,n){let i=t==="ja",r=!e.valid||e.diagnostics.some((p)=>p.severity==="error"),s=e.warnings.length>0,o=r?"is-error":s?"is-warn":"is-ok",a=e.certificate.verdict.toUpperCase(),c=e.certificate.certificate_sha256.slice(0,10),l=e.behaviorDiff?.review.impact,u=l==="breaking"?i?"破壊的変更":"breaking":l==="impact"?i?"振る舞い差分あり":"diff: impact":l??"",d=l&&l!=="unchanged"?`<span class="je-badge ${l==="breaking"?"is-error":"is-warn"}" data-diff-impact="${w(l)}">${w(u)}</span>`:"",f=r?i?"構文・スキーマの修正が必要":"Fix syntax or schema diagnostics":s?i?`${e.warnings.length} 件の指摘`:`${e.warnings.length} finding(s)`:i?"検証通過":"Verified",k=[...e.diagnostics.filter((p)=>p.severity==="error").map((p)=>`<li><code>${w(p.code)}</code><span>${w(p.message)}</span></li>`),...e.warnings.map((p)=>`<li><code>${w(p.rule)}</code><span>#${w(p.blockId)}: ${w(p.message)}</span></li>`)],m=!n&&e.repairs.length>0?`<div class="je-repairs" data-cegis-bar>${e.repairs.slice(0,4).map((p)=>{let y=i?p.summaryJa:p.summary,h=p.verified?"✓ ":"";return`<button type="button" class="je-repair-btn" data-action="apply-repair" data-repair-id="${w(p.id)}" title="${w(p.snippet)}">${w(h+y)}</button>`}).join("")}</div>`:"";return`<div class="je-verify-bar ${o}" data-verify-bar="${w(e.certificate.verdict)}">
    <div class="je-verify-head">
      <div class="je-verify-summary">
        <span class="je-status-dot ${o}" aria-hidden="true"></span>
        <span class="je-verify-verdict" data-cert-verdict="${w(e.certificate.verdict)}" title="${w(a)}">${w(f)}</span>
        ${d}
      </div>
      <div class="je-verify-meta">
        <span class="je-hash" title="Verification certificate SHA-256">sha256:${w(c)}</span>
      </div>
    </div>
    ${k.length>0?`<ul class="je-diag-list">${k.join("")}</ul>`:""}
    ${m}
  </div>`}function hi(e){let t=Kt(e),n=Nt(e),i=Lt(e),r=new Set;for(let o of t)r.add(o.rowA),r.add(o.rowB);let s=new Set(i.subsumedRules.map((o)=>o.ruleIndex));return{conflictRows:r,subsumedRows:s,conflictCount:t.length,uncoveredCount:n.uncoveredCount}}function yi(e,t){let n=t==="ja",i=[];if(e.conflictCount>0)i.push(`<span class="je-badge is-error">⚠ ${e.conflictCount} ${n?"矛盾":"conflict"}</span>`);if(e.uncoveredCount>0)i.push(`<span class="je-badge is-warn">○ ${e.uncoveredCount} ${n?"網羅漏れ":"gap"}</span>`);if(e.subsumedCount>0)i.push(`<span class="je-badge is-warn">⊘ ${e.subsumedCount} ${n?"到達不能 (subsumed)":"subsumed"}</span>`);return i.join("")}function ki(e,t,n){if(t)return`<span class="je-badge is-error" data-row-conflict="true">⚠ ${e+1}</span>`;if(n)return`<span class="je-badge is-warn" data-row-subsumed="true">⊘ ${e+1}</span>`;return`<span>${e+1}</span>`}function Lc(e,t,n){let i=t==="ja",r=n?" disabled":"",s=hi(e),o=e.outcome_columns?.length??e.rules[0]?.outcomes.length??1,a=e.outcome_columns&&e.outcome_columns.length>0?e.outcome_columns:Array.from({length:o},(m,p)=>o===1?"Outcome":`Outcome ${p+1}`),c=e.hit_policy??"first",l=yi({conflictCount:s.conflictCount,uncoveredCount:s.uncoveredCount,subsumedCount:s.subsumedRows.size},t),u=e.conditions.map((m,p)=>{let y=e.condition_domains?.[m];if(!y||y.length===0)return"";let h=[...y,"*"].map((g)=>`<option value="${w(g)}"></option>`).join("");return`<datalist id="je-dl-${w(e.id)}-${p}" data-dl-col="${p}">${h}</datalist>`}).join(""),d=e.conditions.map((m,p)=>{let y=e.condition_domains?.[m]?.join(", ")??"";return`<th>
        <div class="je-col-head">
          <div class="je-col-head-top">
            <input class="je-col-name-input" type="text" data-op="dt-cond-header" data-col-idx="${p}" value="${w(m)}" aria-label="${i?"条件列名":"Condition column"}"${r}/>
            ${!n&&e.conditions.length>1?`<button type="button" class="je-icon-btn is-danger je-col-del" data-action="dt-rm-cond" data-col-idx="${p}" title="${i?"条件列を削除":"Remove condition"}" aria-label="${i?"条件列を削除":"Remove condition"}">${Pe}</button>`:""}
          </div>
          <input class="je-col-domain-input" type="text" data-op="dt-domain" data-col="${w(m)}" data-col-idx="${p}" value="${w(y)}" placeholder="${i?"値の範囲 (任意)":"domain (optional)"}" title="${i?"条件ドメイン（カンマ区切り、空欄で未制約）":"Condition domain (comma-separated, blank for open)"}"${r}/>
        </div>
      </th>`}).join(""),f=a.map((m,p)=>`<th class="is-outcome">
        <div class="je-col-head">
          <div class="je-col-head-top">
            <input class="je-col-name-input" type="text" data-op="dt-out-header" data-col-idx="${p}" value="${w(m)}" aria-label="${i?"結果列名":"Outcome column"}"${r}/>
            ${!n&&a.length>1?`<button type="button" class="je-icon-btn is-danger je-col-del" data-action="dt-rm-out" data-col-idx="${p}" title="${i?"結果列を削除":"Remove outcome"}" aria-label="${i?"結果列を削除":"Remove outcome"}">${Pe}</button>`:""}
          </div>
          <div class="je-col-sub">${i?"結果":"outcome"}</div>
        </div>
      </th>`).join(""),k=e.rules.map((m,p)=>{let y=s.conflictRows.has(p),h=!y&&s.subsumedRows.has(p),g=y?"is-conflict":h?"is-subsumed":"",b=ki(p,y,h),T=e.conditions.map((S,I)=>{let G=(e.condition_domains?.[S]?.length??0)>0?` list="je-dl-${w(e.id)}-${I}"`:"";return`<td class="je-cell-td"><input class="je-cell-input" type="text" data-op="dt-cell" data-row="${p}" data-col="${I}" value="${w(Oc(m.values[I]))}"${G}${r}/></td>`}).join(""),B=a.map((S,I)=>`<td class="je-cell-td is-outcome"><input class="je-cell-input" type="text" data-op="dt-outcome" data-row="${p}" data-col="${I}" value="${w(m.outcomes[I]??"")}"${r}/></td>`).join(""),E=n?"":`<td class="je-ops-td"><div class="je-row-actions je-row-ops">
            <button type="button" class="je-icon-btn" data-action="dt-move-up" data-row="${p}" ${p===0?"disabled":""} title="${i?"上へ移動":"Move up"}" aria-label="${i?"上へ移動":"Move up"}">${Mc}</button>
            <button type="button" class="je-icon-btn" data-action="dt-move-down" data-row="${p}" ${p===e.rules.length-1?"disabled":""} title="${i?"下へ移動":"Move down"}" aria-label="${i?"下へ移動":"Move down"}">${Bc}</button>
            <button type="button" class="je-icon-btn is-danger" data-action="dt-rm-rule" data-row="${p}" ${e.rules.length<=1?"disabled":""} title="${i?"行を削除":"Delete rule"}" aria-label="${i?"行を削除":"Delete rule"}">${Pe}</button>
          </div></td>`;return`<tr class="${g}" data-rule-row="${p}">
        <td class="je-num-td" data-row-gutter="${p}">${b}</td>
        ${T}
        <td class="je-arrow-td" aria-hidden="true">⇒</td>
        ${B}
        ${E}
      </tr>`}).join("");return`<div data-editor-kind="decision_table" style="display:flex;flex-direction:column;gap:10px">
    <div class="je-controls-row">
      <div class="je-controls-group">
        <label class="je-field-label">
          <span>hit_policy</span>
          <select class="je-select" data-op="dt-hit-policy"${r}>
            ${["first","unique","any","collect"].map((m)=>`<option value="${m}"${m===c?" selected":""}>${m}</option>`).join("")}
          </select>
        </label>
        <div class="je-controls-group" data-dt-status-slot>${l}</div>
      </div>
      ${n?"":`<div class="je-controls-group">
               <button type="button" class="je-btn is-sm is-ghost" data-action="dt-add-cond">${Ne}<span>${i?"条件列":"Condition"}</span></button>
               <button type="button" class="je-btn is-sm is-ghost" data-action="dt-add-out">${Ne}<span>${i?"結果列":"Outcome"}</span></button>
             </div>`}
    </div>
    <div class="je-table-wrap">
      <table class="je-table">
        <thead>
          <tr>
            <th class="je-num-th">#</th>
            ${d}
            <th class="je-arrow-th" aria-hidden="true">⇒</th>
            ${f}
            ${n?"":`<th class="je-ops-th" aria-label="${i?"行操作":"Row actions"}"></th>`}
          </tr>
        </thead>
        <tbody>${k}</tbody>
      </table>
      ${n?"":`<button type="button" class="je-table-add-row" data-action="dt-add-rule">${Ne}<span>${i?"ルール行を追加":"Add rule"}</span></button>`}
    </div>
    ${u}
    ${n?"":`<div class="je-hint-line"><span>${i?"セルをクリックして直接編集・行にカーソルを合わせて並べ替えや削除ができます。":"Click any cell to edit live. Hover a row or column header to reorder or remove."}</span></div>`}
  </div>`}function Pc(e,t,n,i,r){let s=t==="ja",o=i?" disabled":"",a=e.mode==="multi",c=a?e.axes.find((g)=>g.id===r)??e.axes[0]:void 0,l=c?.id,u=a?c:e,d=new Set;if(u.initial)d.add(u.initial);for(let g of u.terminal??[])d.add(g);for(let g of u.states??[])d.add(g.name);for(let g of u.transitions)d.add(g.from),d.add(g.to);let f=[...d],k=new Set(u.terminal??[]),m=yn(e,{theme:n,highlightIssues:!0}),p=a?`<div class="je-controls-group">
        <span class="je-field-label">${s?"軸:":"Axis:"}</span>
        ${e.axes.map((g)=>`<button type="button" class="je-btn is-sm${g.id===l?" is-active":""}" data-action="st-select-axis" data-axis-id="${w(g.id)}">#${w(g.id)} (${w(g.title)})</button>`).join("")}
      </div>`:"",y=u.transitions.map((g,b)=>{let T=g.allowed_roles?.join(", ")??"";return`<tr>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-from" data-idx="${b}" data-axis="${w(l??"")}" value="${w(g.from)}"${o}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-to" data-idx="${b}" data-axis="${w(l??"")}" value="${w(g.to)}"${o}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-event" data-idx="${b}" data-axis="${w(l??"")}" value="${w(g.event)}"${o}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-guard" data-idx="${b}" data-axis="${w(l??"")}" value="${w(g.guard??"")}" placeholder="${s?"ガード条件":"guard"}"${o}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-roles" data-idx="${b}" data-axis="${w(l??"")}" value="${w(T)}" placeholder="reviewer, admin"${o}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-dref" data-idx="${b}" data-axis="${w(l??"")}" value="${w(g.decision_ref??"")}" placeholder="&SPEC#gate"${o}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="st-tr-dout" data-idx="${b}" data-axis="${w(l??"")}" value="${w(g.decision_outcome??"")}" placeholder="approve"${o}/></td>
        ${i?"":`<td class="je-ops-td"><div class="je-row-actions je-row-ops"><button type="button" class="je-icon-btn is-danger" data-action="st-rm-tr" data-idx="${b}" data-axis="${w(l??"")}" ${u.transitions.length<=1?"disabled":""} title="${s?"遷移を削除":"Remove transition"}">${Pe}</button></div></td>`}
      </tr>`}).join(""),h=(e.invariants??[]).map((g)=>{let b=g.precedence?"precedence":g.eventually?"eventually":g.irreversible?"irreversible":"forbid";return`<div class="je-inv-row">
        <div class="je-controls-group">
          <span class="je-badge">${w(b)}</span>
          <strong>#${w(g.id)}</strong>
          <span class="je-muted">${w(g.description??"")}</span>
        </div>
        ${i?"":`<button type="button" class="je-icon-btn is-danger je-row-ops" data-action="st-rm-inv" data-inv-id="${w(g.id)}" title="${s?"不変条件を削除":"Remove invariant"}">${Pe}</button>`}
      </div>`}).join("");return`<div data-editor-kind="state_transitions" style="display:flex;flex-direction:column;gap:12px">
    <div class="je-svg-box" data-svg-preview>${m}</div>
    ${p}
    <div class="je-section-card">
      <div class="je-controls-group">
        <label class="je-field-label">
          <span>initial</span>
          <select class="je-select" data-op="st-initial" data-axis="${w(l??"")}"${o}>
            <option value="">(none)</option>
            ${f.map((g)=>`<option value="${w(g)}"${g===u.initial?" selected":""}>${w(g)}</option>`).join("")}
          </select>
        </label>
        <span class="je-field-label">terminal:</span>
        <div class="je-chips">
          ${f.map((g)=>`<button type="button" class="je-chip${k.has(g)?" is-selected":""}" data-action="st-toggle-term" data-state="${w(g)}" data-axis="${w(l??"")}"${o}>${k.has(g)?"◉ ":"○ "}${w(g)}</button>`).join("")}
        </div>
      </div>
    </div>

    <div class="je-section-card">
      <h4 class="je-section-title">
        <span>${s?"遷移一覧 (Transitions)":"Transitions"} (${u.transitions.length})</span>
      </h4>
      <div class="je-table-wrap">
        <table class="je-table">
          <thead>
            <tr>
              <th>from</th>
              <th>to</th>
              <th>event</th>
              <th>guard</th>
              <th>allowed_roles</th>
              <th>decision_ref</th>
              <th>decision_outcome</th>
              ${i?"":'<th class="je-ops-th"></th>'}
            </tr>
          </thead>
          <tbody>${y}</tbody>
        </table>
      </div>
      ${i?"":`<div class="je-inline-form">
              <input class="je-input is-mono" type="text" data-new="st-from" placeholder="from" style="width:105px"/>
              <span class="je-muted">→</span>
              <input class="je-input is-mono" type="text" data-new="st-to" placeholder="to" style="width:105px"/>
              <input class="je-input" type="text" data-new="st-event" placeholder="event" style="width:120px"/>
              <button type="button" class="je-btn is-sm is-primary" data-action="st-add-tr" data-axis="${w(l??"")}">${Ne}<span>${s?"遷移追加":"Add Transition"}</span></button>
            </div>`}
    </div>

    <div class="je-section-card">
      <h4 class="je-section-title">
        <span>${s?"不変条件 (Invariants · ROBDD)":"Temporal & Safety Invariants"} (${e.invariants?.length??0})</span>
      </h4>
      ${h||`<span class="je-muted">${s?"まだ不変条件がありません。":"No invariants defined yet."}</span>`}
      ${i?"":`<div class="je-inline-form">
              <input class="je-input is-mono" type="text" data-new="inv-id" placeholder="inv_id" style="width:105px"/>
              <select class="je-select" data-new="inv-kind">
                <option value="forbid">forbid</option>
                <option value="precedence">precedence</option>
                <option value="eventually">eventually</option>
                <option value="irreversible">irreversible</option>
              </select>
              <input class="je-input is-mono" type="text" data-new="inv-a" placeholder="${a?"axis:state1,state2":"target/when states"}" style="width:155px"/>
              <input class="je-input is-mono" type="text" data-new="inv-b" placeholder="${a?"axis:req_state (opt)":"requires/after (opt)"}" style="width:155px"/>
              <button type="button" class="je-btn is-sm" data-action="st-add-inv">${Ne}<span>${s?"不変条件追加":"Add Invariant"}</span></button>
            </div>`}
    </div>
  </div>`}function Nc(e,t,n){let i=t==="ja",r=n?" disabled":"",s=e.roles.map((a)=>`<th>
        <div class="je-col-head">
          <div class="je-col-head-top">
            <input class="je-col-name-input" type="text" data-op="pm-role-title" data-role-id="${w(a.id)}" value="${w(a.title)}"${r}/>
            ${!n&&e.roles.length>1?`<button type="button" class="je-icon-btn is-danger je-col-del" data-action="pm-rm-role" data-role-id="${w(a.id)}" title="${i?"ロールを削除":"Remove role"}">${Pe}</button>`:""}
          </div>
          <div class="je-muted" style="font-size:10.5px;font-family:var(--jiku-ed-mono)">#${w(a.id)}</div>
        </div>
      </th>`).join(""),o=e.actions.map((a,c)=>{let l=e.roles.map((u)=>{let d=a.permissions[u.id]??"deny",f=d==="allow"?"conditional":d==="conditional"?"deny":"allow";return`<td style="padding:6px 10px">
            <button type="button" class="je-perm-btn is-${d}" data-action="pm-cycle" data-action-idx="${c}" data-role-id="${w(u.id)}" data-next-level="${f}"${r}>${w(d)}</button>
          </td>`}).join("");return`<tr>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="pm-act-name" data-action-idx="${c}" value="${w(a.action)}"${r}/></td>
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="pm-act-res" data-action-idx="${c}" value="${w(a.resource??"")}" placeholder="resource"${r}/></td>
        ${l}
        <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="pm-act-cond" data-action-idx="${c}" value="${w(a.condition??"")}" placeholder="${i?"条件 (conditional時)":"condition"}"${r}/></td>
        ${n?"":`<td class="je-ops-td"><div class="je-row-actions je-row-ops"><button type="button" class="je-icon-btn is-danger" data-action="pm-rm-act" data-action-idx="${c}" ${e.actions.length<=1?"disabled":""} title="${i?"操作を削除":"Remove action"}">${Pe}</button></div></td>`}
      </tr>`}).join("");return`<div data-editor-kind="permission_matrix" style="display:flex;flex-direction:column;gap:10px">
    <div class="je-table-wrap">
      <table class="je-table">
        <thead>
          <tr>
            <th>${i?"操作 (action)":"Action"}</th>
            <th>${i?"対象 (resource)":"Resource"}</th>
            ${s}
            <th>${i?"条件":"Condition"}</th>
            ${n?"":'<th class="je-ops-th"></th>'}
          </tr>
        </thead>
        <tbody>${o}</tbody>
      </table>
    </div>
    ${n?"":`<div class="je-controls-row">
            <div class="je-inline-form">
              <input class="je-input is-mono" type="text" data-new="pm-role-id" placeholder="role_id" style="width:110px"/>
              <input class="je-input" type="text" data-new="pm-role-title" placeholder="${i?"ロール名":"Role title"}" style="width:120px"/>
              <button type="button" class="je-btn is-sm" data-action="pm-add-role">${Ne}<span>${i?"ロール追加":"Add Role"}</span></button>
            </div>
            <div class="je-inline-form">
              <input class="je-input" type="text" data-new="pm-act-name" placeholder="${i?"新しい操作名":"New action"}" style="width:140px"/>
              <button type="button" class="je-btn is-sm is-primary" data-action="pm-add-act">${Ne}<span>${i?"操作追加":"Add Action"}</span></button>
            </div>
          </div>`}
  </div>`}function Kc(e,t,n){let i=t==="ja",r=n?" disabled":"";return`<div data-editor-kind="acceptance_criteria" style="display:flex;flex-direction:column;gap:10px">
    ${e.scenarios.map((o,a)=>{let c=(o.cases??[]).map((l,u)=>{let d=l.inputs.map((f)=>`${f.name}=${typeof f.value==="string"?f.value:JSON.stringify(f.value)}`).join(", ");return`<tr>
            <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="ac-case-id" data-sc="${a}" data-ci="${u}" value="${w(l.id)}"${r}/></td>
            <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="ac-case-inputs" data-sc="${a}" data-ci="${u}" value="${w(d)}"${r}/></td>
            <td class="je-cell-td"><input class="je-cell-input" type="text" data-op="ac-case-expected" data-sc="${a}" data-ci="${u}" value="${w(l.expected)}"${r}/></td>
            ${n?"":`<td class="je-ops-td"><div class="je-row-actions je-row-ops"><button type="button" class="je-icon-btn is-danger" data-action="ac-rm-case" data-sc="${a}" data-ci="${u}" title="${i?"ケースを削除":"Remove case"}">${Pe}</button></div></td>`}
          </tr>`}).join("");return`<div class="je-section-card" data-scenario-idx="${a}">
        <div class="je-controls-row">
          <input class="je-input" type="text" data-op="ac-sc-title" data-sc="${a}" value="${w(o.title)}" style="font-weight:650;flex:1"${r}/>
          ${!n&&e.scenarios.length>1?`<button type="button" class="je-icon-btn is-danger" data-action="ac-rm-sc" data-sc="${a}" title="${i?"シナリオを削除":"Remove scenario"}">${Pe}</button>`:""}
        </div>
        <div class="je-controls-row">
          <label class="je-field-label" style="flex:1"><span>Given</span><input class="je-input" style="flex:1" type="text" data-op="ac-sc-given" data-sc="${a}" value="${w(o.given)}"${r}/></label>
          <label class="je-field-label" style="flex:1"><span>When</span><input class="je-input" style="flex:1" type="text" data-op="ac-sc-when" data-sc="${a}" value="${w(o.when)}"${r}/></label>
          <label class="je-field-label" style="flex:1"><span>Then</span><input class="je-input" style="flex:1" type="text" data-op="ac-sc-then" data-sc="${a}" value="${w(o.then)}"${r}/></label>
        </div>
        <div class="je-table-wrap">
          <table class="je-table">
            <thead><tr><th>ID</th><th>Inputs (k=v, ...)</th><th>Expected</th>${n?"":'<th class="je-ops-th"></th>'}</tr></thead>
            <tbody>${c||`<tr><td colspan="${n?3:4}" class="je-muted" style="padding:10px 12px">${i?"ケース未登録":"No cases yet"}</td></tr>`}</tbody>
          </table>
        </div>
        ${n?"":`<div class="je-inline-form">
                <input class="je-input is-mono" type="text" data-new="ac-id-${a}" placeholder="AC-${(o.cases?.length??0)+1}" style="width:90px"/>
                <input class="je-input is-mono" type="text" data-new="ac-inputs-${a}" placeholder="tier=free, total=30" style="width:190px"/>
                <input class="je-input" type="text" data-new="ac-expected-${a}" placeholder="expected" style="width:120px"/>
                <button type="button" class="je-btn is-sm" data-action="ac-add-case" data-sc="${a}">${Ne}<span>${i?"ケース追加":"Add Case"}</span></button>
              </div>`}
      </div>`}).join("")}
    ${n?"":`<div><button type="button" class="je-btn is-sm is-ghost" data-action="ac-add-sc">${Ne}<span>${i?"シナリオ追加":"Add Scenario"}</span></button></div>`}
  </div>`}function Js(e,t,n,i,r,s){switch(e.type){case"decision_table":return Lc(e,n,r);case"state_transitions":return Pc(e,n,i,r,s);case"permission_matrix":return Nc(e,n,r);case"acceptance_criteria":return Kc(e,n,r);default:return`<div data-editor-kind="code-fallback">
        <p class="je-muted" style="margin:0 0 8px">${n==="ja"?`${e.type} ブロックを正規 Jiku テキストで編集します。`:`Edit ${e.type} block directly in canonical Jiku syntax.`}</p>
        <textarea class="je-code-area" data-role="block-code"${r?" readonly":""}>${w(t)}</textarea>
        ${r?"":`<div style="margin-top:8px"><button type="button" class="je-btn is-primary" data-action="apply-block-code">${n==="ja"?"コードを反映":"Apply Code"}</button></div>`}
      </div>`}}function Ms(e,t={}){let n=t.locale??"en",i=n==="ja",r=t.theme??"light",s=t.mode??"visual",o=Boolean(t.readOnly),a=Boolean(t.hideActions),c=o?" disabled":"",l=s==="code"?`<div>
          <textarea class="je-code-area" data-role="block-code"${o?" readonly":""}>${w(e.blockSource)}</textarea>
          ${o?"":`<div style="margin-top:8px"><button type="button" class="je-btn is-primary" data-action="apply-block-code">${i?"コードを反映":"Apply Code"}</button></div>`}
        </div>`:Js(e.block,e.blockSource,n,r,o,t.activeAxisId);return`<div class="je-shell" data-block-editor="${w(e.block.id)}">
    <div class="je-toolbar">
      <div class="je-toolbar-left">
        <input class="je-title-input" type="text" data-op="block-title" value="${w(e.block.title)}" aria-label="${i?"ブロックタイトル":"Block title"}"${c}/>
        <span class="je-meta-tag">#${w(e.block.id)}</span>
        <span class="je-meta-tag">${w(e.block.type)}</span>
      </div>
      <div class="je-toolbar-right">
        <div class="je-seg" role="group" aria-label="Mode">
          <button type="button" class="je-btn${s==="visual"?" is-active":""}" data-action="set-mode" data-mode="visual">${i?"ビジュアル":"Visual"}</button>
          <button type="button" class="je-btn${s==="code"?" is-active":""}" data-action="set-mode" data-mode="code">${i?"コード":"Code"}</button>
        </div>
        ${o?"":`<button type="button" class="je-icon-btn" data-action="undo" ${e.canUndo?"":"disabled"} title="${i?"元に戻す":"Undo"}" aria-label="${i?"元に戻す":"Undo"}">${As}</button>
               <button type="button" class="je-icon-btn" data-action="redo" ${e.canRedo?"":"disabled"} title="${i?"やり直す":"Redo"}" aria-label="${i?"やり直す":"Redo"}">${Cs}</button>`}
        ${a||o?"":`<button type="button" class="je-btn is-ghost" data-action="cancel">${i?"キャンセル":"Cancel"}</button>
               <button type="button" class="je-btn is-primary" data-action="save" ${e.valid?"":"disabled"}>${i?"保存":"Save"}</button>`}
      </div>
    </div>
    <div data-verify-slot>${vn(e,n,o)}</div>
    <div class="je-body">${l}</div>
  </div>`}function Bs(e,t={}){let n=t.locale??"en",i=n==="ja",r=t.theme??"light",s=t.mode??"visual",o=Boolean(t.readOnly),a=Boolean(t.hideActions),c=Boolean(t.hideModeSwitch),l=e.document??e.draftDocument,u=l?.blocks??[],d=u.find((h)=>h.id===e.selectedBlockId)??u[0],f=u.length>0?`<div class="je-block-tabs" role="tablist">
          ${u.map((h)=>`<button type="button" role="tab" aria-selected="${d?.id===h.id?"true":"false"}" class="je-block-tab${d?.id===h.id?" is-active":""}" data-action="select-block" data-block-id="${w(h.id)}"><span class="je-block-tab-id">#${w(h.id)}</span><span>${w(h.title)}</span></button>`).join("")}
        </div>`:"",k=d?Js(d,e.source,n,r,o,t.activeAxisId):`<p class="je-muted">${i?"編集可能なブロックが見つかりません。コードモードで修正してください。":"No valid block found. Switch to Code mode to fix syntax."}</p>`,m=`<div>
    <textarea class="je-code-area" data-role="spec-code"${o?" readonly":""}>${w(e.source)}</textarea>
    ${o?"":`<div style="margin-top:8px"><button type="button" class="je-btn is-primary" data-action="apply-spec-code">${i?"ソースを反映":"Apply Source"}</button></div>`}
  </div>`,p=s==="code"?m:s==="split"?`<div class="je-split"><div>${k}</div><div>${m}</div></div>`:k,y=e.dirty?`<span class="je-badge is-warn">${i?"未保存":"unsaved"}</span>`:"";return`<div class="je-shell" data-spec-editor>
    <div class="je-toolbar">
      <div class="je-toolbar-left">
        <strong class="je-doc-title">${w(l?.title??t.filePath??"Jiku Spec")}</strong>
        ${t.filePath?`<span class="je-meta-tag">${w(t.filePath)}</span>`:""}
        <span data-dirty-slot>${y}</span>
      </div>
      <div class="je-toolbar-right">
        ${c?"":`<div class="je-seg" role="group" aria-label="Mode">
                <button type="button" class="je-btn${s==="visual"?" is-active":""}" data-action="set-mode" data-mode="visual">${i?"ビジュアル":"Visual"}</button>
                <button type="button" class="je-btn${s==="split"?" is-active":""}" data-action="set-mode" data-mode="split">${i?"分割":"Split"}</button>
                <button type="button" class="je-btn${s==="code"?" is-active":""}" data-action="set-mode" data-mode="code">${i?"コード":"Code"}</button>
              </div>`}
        ${o?"":`${c?"":'<button type="button" class="je-btn is-ghost is-sm" data-action="format">fmt</button>'}
               <button type="button" class="je-icon-btn" data-action="undo" ${e.canUndo?"":"disabled"} title="${i?"元に戻す":"Undo"}" aria-label="${i?"元に戻す":"Undo"}">${As}</button>
               <button type="button" class="je-icon-btn" data-action="redo" ${e.canRedo?"":"disabled"} title="${i?"やり直す":"Redo"}" aria-label="${i?"やり直す":"Redo"}">${Cs}</button>`}
        ${a||o?"":`<button type="button" class="je-btn is-primary" data-action="save" ${e.valid?"":"disabled"}>${i?"保存":"Save"}</button>`}
      </div>
    </div>
    <div data-verify-slot>${vn(e,n,o)}</div>
    ${s!=="code"?f:""}
    <div class="je-body">${p}</div>
  </div>`}var vi=`
:host {
  --jiku-ed-bg: #ffffff;
  --jiku-ed-surface: #f8fafc;
  --jiku-ed-surface-muted: #f1f5f9;
  --jiku-ed-border: #e2e8f0;
  --jiku-ed-border-strong: #94a3b8;
  --jiku-ed-text: #0f172a;
  --jiku-ed-text-muted: #64748b;
  --jiku-ed-accent: #1d4ed8;
  --jiku-ed-accent-bg: #eff6ff;
  --jiku-ed-accent-text: #ffffff;
  --jiku-ed-ok: #059669;
  --jiku-ed-ok-bg: #ecfdf5;
  --jiku-ed-warn: #b45309;
  --jiku-ed-warn-bg: #fffbeb;
  --jiku-ed-error: #dc2626;
  --jiku-ed-error-bg: #fef2f2;
  --jiku-ed-radius: 12px;
  --jiku-ed-font: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
  --jiku-ed-mono: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;

  display: block;
  box-sizing: border-box;
  font-family: var(--jiku-ed-font);
  color: var(--jiku-ed-text);
  font-size: 13px;
  line-height: 1.5;
  width: 100%;
  min-width: 0;
  max-width: 100%;
  -webkit-font-smoothing: antialiased;
}

:host([theme="dark"]) {
  --jiku-ed-bg: #0f172a;
  --jiku-ed-surface: #162033;
  --jiku-ed-surface-muted: #1e293b;
  --jiku-ed-border: #293548;
  --jiku-ed-border-strong: #64748b;
  --jiku-ed-text: #f8fafc;
  --jiku-ed-text-muted: #94a3b8;
  --jiku-ed-accent: #60a5fa;
  --jiku-ed-accent-bg: #1e3a5f;
  --jiku-ed-accent-text: #0f172a;
  --jiku-ed-ok: #34d399;
  --jiku-ed-ok-bg: #064e3b;
  --jiku-ed-warn: #fbbf24;
  --jiku-ed-warn-bg: #451a03;
  --jiku-ed-error: #f87171;
  --jiku-ed-error-bg: #450a0a;
}

*, *::before, *::after {
  box-sizing: border-box;
}

.je-shell {
  background: var(--jiku-ed-bg);
  border: 1px solid var(--jiku-ed-border);
  border-radius: var(--jiku-ed-radius);
  overflow: hidden;
  max-width: 100%;
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.04);
}

/* ── Top Header / Toolbar ── */
.je-toolbar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px 12px;
  padding: 10px 16px;
  background: var(--jiku-ed-bg);
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-toolbar-left,
.je-toolbar-right {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  min-width: 0;
}

.je-doc-title {
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--jiku-ed-text);
}

.je-title-input {
  font: inherit;
  font-size: 14px;
  font-weight: 650;
  letter-spacing: -0.01em;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 1px solid transparent;
  border-radius: 6px;
  padding: 3px 7px;
  margin-left: -7px;
  min-width: 140px;
  max-width: 280px;
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.je-title-input:hover {
  background: var(--jiku-ed-surface);
}

.je-title-input:focus {
  background: var(--jiku-ed-bg);
  border-color: var(--jiku-ed-accent);
  outline: none;
}

.je-meta-tag {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  padding: 1px 7px;
  border-radius: 5px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 500;
  color: var(--jiku-ed-text-muted);
  background: var(--jiku-ed-surface-muted);
}

/* ── Badges & Status Dots ── */
.je-badge {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 8px;
  border-radius: 6px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 600;
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text-muted);
  border: 1px solid transparent;
}

.je-badge.is-ok {
  background: var(--jiku-ed-ok-bg);
  color: var(--jiku-ed-ok);
}

.je-badge.is-warn {
  background: var(--jiku-ed-warn-bg);
  color: var(--jiku-ed-warn);
}

.je-badge.is-error {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
}

.je-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
  background: var(--jiku-ed-text-muted);
}

.je-status-dot.is-ok {
  background: var(--jiku-ed-ok);
}

.je-status-dot.is-warn {
  background: var(--jiku-ed-warn);
}

.je-status-dot.is-error {
  background: var(--jiku-ed-error);
}

/* ── Buttons ── */
.je-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  height: 28px;
  padding: 0 10px;
  border-radius: 7px;
  border: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
  transition: background-color 0.12s ease, border-color 0.12s ease, color 0.12s ease;
}

.je-btn svg {
  width: 13px;
  height: 13px;
  flex-shrink: 0;
  display: block;
}

.je-btn:hover:not(:disabled) {
  background: var(--jiku-ed-surface);
  border-color: var(--jiku-ed-border-strong);
}

.je-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

.je-btn.is-ghost {
  border-color: transparent;
  background: transparent;
  color: var(--jiku-ed-text-muted);
  padding: 0 8px;
}

.je-btn.is-ghost:hover:not(:disabled) {
  background: var(--jiku-ed-surface-muted);
  border-color: transparent;
  color: var(--jiku-ed-text);
}

.je-btn.is-primary {
  background: var(--jiku-ed-accent);
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

.je-btn.is-primary:hover:not(:disabled) {
  filter: brightness(1.06);
  background: var(--jiku-ed-accent);
  border-color: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

.je-btn.is-active {
  background: var(--jiku-ed-bg);
  border-color: transparent;
  color: var(--jiku-ed-text);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

.je-btn.is-danger:hover:not(:disabled) {
  background: var(--jiku-ed-error-bg);
  border-color: transparent;
  color: var(--jiku-ed-error);
}

.je-btn.is-sm {
  height: 26px;
  padding: 0 8px;
  font-size: 11.5px;
}

/* Borderless Notion-like icon buttons (row/column actions) */
.je-icon-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  padding: 0;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--jiku-ed-text-muted);
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 0.12s ease, color 0.12s ease, opacity 0.12s ease;
}

.je-icon-btn svg {
  width: 14px;
  height: 14px;
  display: block;
}

.je-icon-btn:hover:not(:disabled) {
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text);
}

.je-icon-btn.is-danger:hover:not(:disabled) {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
}

.je-icon-btn:disabled {
  opacity: 0.25;
  cursor: not-allowed;
}

.je-seg {
  display: inline-flex;
  align-items: center;
  padding: 2px;
  gap: 2px;
  border-radius: 8px;
  background: var(--jiku-ed-surface-muted);
}

.je-seg .je-btn {
  height: 24px;
  border: 0;
  border-radius: 6px;
  padding: 0 9px;
  background: transparent;
  color: var(--jiku-ed-text-muted);
}

.je-seg .je-btn:hover:not(:disabled) {
  color: var(--jiku-ed-text);
  background: transparent;
}

.je-seg .je-btn.is-active {
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  box-shadow: 0 1px 2px rgba(15, 23, 42, 0.08);
}

/* ── Verification Status Strip (calm at rest, prominent only on findings/errors) ── */
.je-verify-bar {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 8px 16px;
  border-bottom: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-surface);
  font-size: 12px;
}

.je-verify-bar.is-ok {
  background: var(--jiku-ed-surface);
}

.je-verify-bar.is-warn {
  background: var(--jiku-ed-warn-bg);
}

.je-verify-bar.is-error {
  background: var(--jiku-ed-error-bg);
}

.je-verify-head {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.je-verify-summary {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 7px;
  min-width: 0;
}

.je-verify-verdict {
  font-weight: 600;
  color: var(--jiku-ed-text);
  font-size: 12px;
}

.je-verify-bar.is-ok .je-verify-verdict {
  color: var(--jiku-ed-ok);
}

.je-verify-bar.is-warn .je-verify-verdict {
  color: var(--jiku-ed-warn);
}

.je-verify-bar.is-error .je-verify-verdict {
  color: var(--jiku-ed-error);
}

.je-verify-meta {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.je-hash {
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  color: var(--jiku-ed-text-muted);
}

.je-diag-list {
  margin: 0;
  padding: 6px 0 2px;
  border-top: 1px solid color-mix(in srgb, var(--jiku-ed-border) 70%, transparent);
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.je-diag-list li {
  display: block;
  min-width: 0;
  overflow-wrap: anywhere;
  font-size: 11.5px;
  line-height: 1.45;
}

.je-diag-list code {
  display: inline-block;
  font-family: var(--jiku-ed-mono);
  font-size: 10.5px;
  font-weight: 600;
  padding: 1px 5px;
  margin-right: 6px;
  border-radius: 4px;
  background: rgba(15, 23, 42, 0.08);
}

.je-repairs {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  padding-top: 2px;
}

.je-repair-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 4px 10px;
  border-radius: 7px;
  border: 1px solid color-mix(in srgb, var(--jiku-ed-accent) 35%, transparent);
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-accent);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  max-width: 100%;
  white-space: normal;
  text-align: left;
  overflow-wrap: anywhere;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.je-repair-btn:hover {
  background: var(--jiku-ed-accent);
  color: var(--jiku-ed-accent-text);
}

/* ── Block Tabs (clean Notion underline tabs) ── */
.je-block-tabs {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 4px;
  padding: 0 14px;
  background: var(--jiku-ed-bg);
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-block-tab {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 8px 8px 7px;
  border: 0;
  border-bottom: 2px solid transparent;
  background: transparent;
  color: var(--jiku-ed-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  cursor: pointer;
  white-space: nowrap;
  transition: color 0.12s ease, border-color 0.12s ease;
}

.je-block-tab:hover {
  color: var(--jiku-ed-text);
}

.je-block-tab.is-active {
  color: var(--jiku-ed-text);
  border-bottom-color: var(--jiku-ed-accent);
  font-weight: 650;
}

.je-block-tab-id {
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  color: var(--jiku-ed-text-muted);
}

.je-block-tab.is-active .je-block-tab-id {
  color: var(--jiku-ed-accent);
}

/* ── Body & Split Layout ── */
.je-body {
  padding: 14px 16px 16px;
  display: flex;
  flex-direction: column;
  gap: 12px;
  min-width: 0;
  max-width: 100%;
}

.je-body > * {
  min-width: 0;
  max-width: 100%;
}

.je-split {
  display: grid;
  grid-template-columns: minmax(0, 1.15fr) minmax(0, 0.85fr);
  gap: 14px;
  align-items: start;
}

@media (max-width: 820px) {
  .je-split {
    grid-template-columns: 1fr;
  }
}

.je-controls-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.je-controls-group {
  display: inline-flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
}

.je-field-label {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 550;
  color: var(--jiku-ed-text-muted);
}

.je-input,
.je-select {
  font: inherit;
  font-size: 12px;
  color: var(--jiku-ed-text);
  background: var(--jiku-ed-bg);
  border: 1px solid var(--jiku-ed-border);
  border-radius: 7px;
  padding: 4px 8px;
  height: 28px;
  min-width: 0;
  transition: border-color 0.12s ease, box-shadow 0.12s ease;
}

.je-input:focus,
.je-select:focus {
  outline: none;
  border-color: var(--jiku-ed-accent);
  box-shadow: 0 0 0 2px color-mix(in srgb, var(--jiku-ed-accent) 16%, transparent);
}

.je-input.is-mono {
  font-family: var(--jiku-ed-mono);
  font-size: 12px;
}

/* ── Notion-Grade Editable Table ── */
.je-table-wrap {
  width: 100%;
  overflow-x: auto;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 10px;
  background: var(--jiku-ed-bg);
}

.je-table {
  width: 100%;
  border-collapse: collapse;
  font-size: 12.5px;
}

.je-table th,
.je-table td {
  border-bottom: 1px solid var(--jiku-ed-border);
  border-right: 1px solid var(--jiku-ed-border);
  text-align: left;
  vertical-align: middle;
}

.je-table th:last-child,
.je-table td:last-child,
.je-table th:has(+ .je-ops-th),
.je-table td:has(+ .je-ops-td) {
  border-right: 0;
}

.je-table tbody tr:last-child td {
  border-bottom: 0;
}

.je-table thead th {
  background: var(--jiku-ed-surface);
  font-weight: 600;
  color: var(--jiku-ed-text);
  padding: 7px 10px;
  vertical-align: top;
}

.je-table thead th.je-num-th {
  width: 38px;
  text-align: center;
  color: var(--jiku-ed-text-muted);
  font-weight: 500;
  font-size: 11px;
  vertical-align: middle;
  padding: 6px;
}

.je-table thead th.je-arrow-th {
  width: 28px;
  text-align: center;
  color: var(--jiku-ed-text-muted);
  font-weight: 500;
  vertical-align: middle;
  padding: 6px 2px;
}

.je-table thead th.je-ops-th {
  width: 78px;
  padding: 6px;
  vertical-align: middle;
}

.je-table thead th.is-outcome,
.je-table thead th.is-outcome + th.je-ops-th {
  background: color-mix(in srgb, var(--jiku-ed-ok-bg) 52%, var(--jiku-ed-surface));
  box-shadow: inset 0 2px 0 color-mix(in srgb, var(--jiku-ed-ok) 65%, transparent);
}

.je-col-head {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 96px;
}

.je-col-head-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 4px;
}

.je-col-name-input {
  width: 100%;
  min-width: 56px;
  font: inherit;
  font-size: 12px;
  font-weight: 650;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 0;
  border-radius: 5px;
  padding: 2px 4px;
  margin-left: -4px;
  transition: background-color 0.12s ease, box-shadow 0.12s ease;
}

.je-col-name-input:hover {
  background: color-mix(in srgb, var(--jiku-ed-bg) 75%, transparent);
}

.je-col-name-input:focus {
  outline: none;
  background: var(--jiku-ed-bg);
  box-shadow: inset 0 0 0 1.5px var(--jiku-ed-accent);
}

.je-col-domain-input {
  width: 100%;
  min-width: 72px;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  font-weight: 450;
  color: var(--jiku-ed-text-muted);
  background: transparent;
  border: 0;
  border-radius: 5px;
  padding: 2px 4px;
  margin-left: -4px;
  transition: background-color 0.12s ease, color 0.12s ease, box-shadow 0.12s ease;
}

.je-col-domain-input::placeholder {
  color: color-mix(in srgb, var(--jiku-ed-text-muted) 65%, transparent);
}

.je-col-domain-input:hover {
  background: color-mix(in srgb, var(--jiku-ed-bg) 80%, transparent);
  color: var(--jiku-ed-text);
}

.je-col-domain-input:focus {
  outline: none;
  background: var(--jiku-ed-bg);
  color: var(--jiku-ed-text);
  box-shadow: inset 0 0 0 1.5px var(--jiku-ed-accent);
}

.je-col-sub {
  font-size: 10.5px;
  font-weight: 500;
  color: var(--jiku-ed-ok);
  padding: 2px 0;
  opacity: 0.85;
}

/* Hover-reveal column delete & row controls */
.je-col-del {
  opacity: 0;
}

.je-table thead th:hover .je-col-del,
.je-table thead th:focus-within .je-col-del {
  opacity: 1;
}

.je-table tbody tr {
  transition: background-color 0.1s ease;
}

.je-table tbody tr:hover {
  background: color-mix(in srgb, var(--jiku-ed-surface) 75%, transparent);
}

.je-table tbody tr.is-conflict {
  background: var(--jiku-ed-error-bg);
}

.je-table tbody tr.is-conflict td:first-child {
  box-shadow: inset 3px 0 0 var(--jiku-ed-error);
}

.je-table tbody tr.is-subsumed {
  background: var(--jiku-ed-surface-muted);
  color: var(--jiku-ed-text-muted);
}

.je-table tbody tr.is-subsumed .je-cell-input {
  text-decoration: line-through;
  color: var(--jiku-ed-text-muted);
}

.je-table td.je-num-td {
  width: 38px;
  padding: 6px;
  text-align: center;
  font-family: var(--jiku-ed-mono);
  font-size: 11px;
  color: var(--jiku-ed-text-muted);
  user-select: none;
}

.je-table td.je-arrow-td {
  width: 28px;
  padding: 6px 2px;
  text-align: center;
  color: var(--jiku-ed-text-muted);
  font-size: 12px;
  user-select: none;
}

.je-table td.je-cell-td {
  padding: 0;
}

.je-table td.je-cell-td.is-outcome,
.je-table td.je-cell-td.is-outcome + td.je-ops-td {
  background: color-mix(in srgb, var(--jiku-ed-ok-bg) 28%, transparent);
}

.je-table td.je-ops-td {
  width: 78px;
  padding: 4px 6px;
  text-align: right;
  white-space: nowrap;
}

.je-cell-input {
  display: block;
  width: 100%;
  min-width: 74px;
  min-height: 36px;
  font: inherit;
  font-family: var(--jiku-ed-mono);
  font-size: 12.5px;
  color: var(--jiku-ed-text);
  background: transparent;
  border: 0;
  border-radius: 0;
  padding: 8px 11px;
  transition: background-color 0.1s ease, box-shadow 0.1s ease;
}

.je-table td.je-cell-td.is-outcome .je-cell-input {
  font-weight: 600;
}

.je-cell-input:hover:not(:disabled) {
  background: color-mix(in srgb, var(--jiku-ed-accent-bg) 42%, transparent);
}

.je-cell-input:focus {
  outline: none;
  background: var(--jiku-ed-bg);
  box-shadow: inset 0 0 0 2px var(--jiku-ed-accent);
}

.je-row-actions {
  display: inline-flex;
  align-items: center;
  justify-content: flex-end;
  gap: 2px;
  white-space: nowrap;
}

.je-row-ops {
  opacity: 0;
  transition: opacity 0.12s ease;
}

.je-table tbody tr:hover .je-row-ops,
.je-table tbody tr:focus-within .je-row-ops {
  opacity: 1;
}

@media (hover: none) {
  .je-col-del,
  .je-row-ops {
    opacity: 0.65;
  }
}

.je-table-add-row {
  display: flex;
  align-items: center;
  gap: 6px;
  width: 100%;
  padding: 8px 12px;
  border: 0;
  border-top: 1px solid var(--jiku-ed-border);
  background: transparent;
  color: var(--jiku-ed-text-muted);
  font: inherit;
  font-size: 12px;
  font-weight: 550;
  text-align: left;
  cursor: pointer;
  transition: background-color 0.12s ease, color 0.12s ease;
}

.je-table-add-row:hover {
  background: var(--jiku-ed-surface);
  color: var(--jiku-ed-accent);
}

.je-table-add-row svg {
  width: 14px;
  height: 14px;
}

/* ── Non-table sections (State, Permissions, Acceptance) ── */
.je-svg-box {
  padding: 12px;
  border: 1px solid var(--jiku-ed-border);
  border-radius: 10px;
  background: var(--jiku-ed-bg);
  overflow-x: auto;
}

.je-svg-box svg {
  max-width: 100%;
  height: auto;
  display: block;
  margin: 0 auto;
}

.je-section-card {
  border: 1px solid var(--jiku-ed-border);
  border-radius: 10px;
  padding: 12px 14px;
  background: var(--jiku-ed-bg);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.je-section-title {
  margin: 0;
  font-size: 12.5px;
  font-weight: 650;
  color: var(--jiku-ed-text);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.je-inv-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 0;
  border-bottom: 1px solid var(--jiku-ed-border);
}

.je-inv-row:last-of-type {
  border-bottom: 0;
}

.je-inv-row .je-row-ops {
  opacity: 0;
}

.je-inv-row:hover .je-row-ops,
.je-inv-row:focus-within .je-row-ops {
  opacity: 1;
}

.je-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.je-chip {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 3px 9px;
  border-radius: 999px;
  border: 1px solid var(--jiku-ed-border);
  background: var(--jiku-ed-bg);
  font-family: var(--jiku-ed-mono);
  font-size: 11.5px;
  cursor: pointer;
  color: var(--jiku-ed-text);
  transition: background-color 0.12s ease, border-color 0.12s ease;
}

.je-chip:hover:not(:disabled) {
  border-color: var(--jiku-ed-border-strong);
}

.je-chip.is-selected {
  background: var(--jiku-ed-ok-bg);
  border-color: color-mix(in srgb, var(--jiku-ed-ok) 55%, transparent);
  color: var(--jiku-ed-ok);
  font-weight: 650;
}

.je-perm-btn {
  min-width: 92px;
  padding: 4px 10px;
  border-radius: 999px;
  border: 1px solid transparent;
  font: inherit;
  font-family: var(--jiku-ed-mono);
  font-size: 11.5px;
  font-weight: 650;
  cursor: pointer;
  transition: filter 0.12s ease;
}

.je-perm-btn:hover:not(:disabled) {
  filter: brightness(0.96);
}

.je-perm-btn.is-allow {
  background: var(--jiku-ed-ok-bg);
  color: var(--jiku-ed-ok);
}

.je-perm-btn.is-conditional {
  background: var(--jiku-ed-warn-bg);
  color: var(--jiku-ed-warn);
}

.je-perm-btn.is-deny {
  background: var(--jiku-ed-error-bg);
  color: var(--jiku-ed-error);
}

.je-code-area {
  width: 100%;
  min-height: 220px;
  padding: 12px;
  font-family: var(--jiku-ed-mono);
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--jiku-ed-text);
  background: var(--jiku-ed-surface);
  border: 1px solid var(--jiku-ed-border);
  border-radius: 8px;
  resize: vertical;
}

.je-code-area:focus {
  outline: none;
  border-color: var(--jiku-ed-accent);
}

.je-inline-form {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 6px;
  padding-top: 2px;
}

.je-muted {
  color: var(--jiku-ed-text-muted);
  font-size: 12px;
}

.je-hint-line {
  font-size: 11.5px;
  color: var(--jiku-ed-text-muted);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}
`;function Ft(e){return e.split(",").map((t)=>t.trim()).filter(Boolean)}function Ls(e){return e.split(",").map((t)=>t.trim()).filter(Boolean).map((t)=>{let n=t.indexOf("=");if(n<0)return{name:t,value:""};let i=t.slice(0,n).trim(),r=t.slice(n+1).trim();if(r==="true")return{name:i,value:!0};if(r==="false")return{name:i,value:!1};if(r==="null")return{name:i,value:null};if(/^-?\d+(?:\.\d+)?$/.test(r))return{name:i,value:Number(r)};return{name:i,value:r}}).filter((t)=>t.name.length>0)}function Os(e,t){let n=e.trim();if(!n)return;if(!t){let r=Ft(n);return r.length>0?{states:r}:void 0}let i={};for(let r of n.split(";")){let s=r.trim();if(!s)continue;let o=s.indexOf(":");if(o<0)continue;let a=s.slice(0,o).trim(),c=Ft(s.slice(o+1));if(a&&c.length>0)i[a]=c}return Object.keys(i).length>0?{axes:i}:void 0}function bn(e,t){let n=e.dataset.op;if(!n)return null;let i=e.value;switch(n){case"block-title":return{type:"set_title",title:i};case"dt-hit-policy":return{type:"dt_set_hit_policy",hitPolicy:i};case"dt-cond-header":return{type:"dt_set_condition_header",colIndex:Number(e.dataset.colIdx),header:i};case"dt-out-header":return{type:"dt_set_outcome_header",colIndex:Number(e.dataset.colIdx),header:i};case"dt-domain":{let r=e.dataset.colIdx,s=(t.type==="decision_table"&&r!==void 0?t.conditions[Number(r)]:void 0)??e.dataset.col??"",o=Ft(i);return{type:"dt_set_condition_domain",column:s,values:o.length>0?o:null}}case"dt-cell":{let r=i.includes(",")?Ft(i):i;return{type:"dt_set_cell",rowIndex:Number(e.dataset.row),colIndex:Number(e.dataset.col),value:r}}case"dt-outcome":return{type:"dt_set_outcome",rowIndex:Number(e.dataset.row),colIndex:Number(e.dataset.col),value:i};case"st-initial":return{type:"st_set_initial",state:i||null,axisId:e.dataset.axis||void 0};case"st-tr-from":return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{from:i}};case"st-tr-to":return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{to:i}};case"st-tr-event":return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{event:i}};case"st-tr-guard":return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{guard:i||null}};case"st-tr-roles":{let r=Ft(i);return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{allowedRoles:r.length>0?r:null}}}case"st-tr-dref":return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{decisionRef:i||null}};case"st-tr-dout":return{type:"st_update_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0,patch:{decisionOutcome:i||null}};case"pm-role-title":return{type:"pm_update_role",roleId:e.dataset.roleId??"",title:i};case"pm-act-name":return{type:"pm_update_action",actionIndex:Number(e.dataset.actionIdx),patch:{action:i}};case"pm-act-res":return{type:"pm_update_action",actionIndex:Number(e.dataset.actionIdx),patch:{resource:i||null}};case"pm-act-cond":return{type:"pm_update_action",actionIndex:Number(e.dataset.actionIdx),patch:{condition:i||null}};case"ac-sc-title":return{type:"ac_update_scenario",scenarioIndex:Number(e.dataset.sc),patch:{title:i}};case"ac-sc-given":return{type:"ac_update_scenario",scenarioIndex:Number(e.dataset.sc),patch:{given:i}};case"ac-sc-when":return{type:"ac_update_scenario",scenarioIndex:Number(e.dataset.sc),patch:{when:i}};case"ac-sc-then":return{type:"ac_update_scenario",scenarioIndex:Number(e.dataset.sc),patch:{then:i}};case"ac-case-id":return{type:"ac_update_case",scenarioIndex:Number(e.dataset.sc),caseIndex:Number(e.dataset.ci),patch:{id:i}};case"ac-case-inputs":return{type:"ac_update_case",scenarioIndex:Number(e.dataset.sc),caseIndex:Number(e.dataset.ci),patch:{inputs:Ls(i)}};case"ac-case-expected":return{type:"ac_update_case",scenarioIndex:Number(e.dataset.sc),caseIndex:Number(e.dataset.ci),patch:{expected:i}};default:return null}}function Ps(e,t,n){let i=e.dataset.action;if(!i)return null;let r=(s)=>(t.querySelector(s)?.value??"").trim();switch(i){case"dt-add-rule":return{type:"dt_add_rule"};case"dt-add-cond":return{type:"dt_add_condition_column",header:`cond_${(n.type==="decision_table"?n.conditions.length:0)+1}`};case"dt-rm-cond":return{type:"dt_remove_condition_column",colIndex:Number(e.dataset.colIdx)};case"dt-add-out":return{type:"dt_add_outcome_column",header:"Outcome"};case"dt-rm-out":return{type:"dt_remove_outcome_column",colIndex:Number(e.dataset.colIdx)};case"dt-rm-rule":return{type:"dt_remove_rule",rowIndex:Number(e.dataset.row)};case"dt-move-up":{let s=Number(e.dataset.row);return s>0?{type:"dt_move_rule",fromIndex:s,toIndex:s-1}:null}case"dt-move-down":{let s=Number(e.dataset.row);return{type:"dt_move_rule",fromIndex:s,toIndex:s+1}}case"st-toggle-term":return{type:"st_toggle_terminal",state:e.dataset.state??"",axisId:e.dataset.axis||void 0};case"st-rm-tr":return{type:"st_remove_transition",index:Number(e.dataset.idx),axisId:e.dataset.axis||void 0};case"st-add-tr":{let s=r('[data-new="st-from"]'),o=r('[data-new="st-to"]'),a=r('[data-new="st-event"]');if(!s||!o||!a)return null;return{type:"st_add_transition",from:s,to:o,event:a,axisId:e.dataset.axis||void 0}}case"st-rm-inv":return{type:"st_remove_invariant",invariantId:e.dataset.invId??""};case"st-add-inv":{let s=r('[data-new="inv-id"]'),o=r('[data-new="inv-kind"]')||"forbid",a=n.type==="state_transitions"&&n.mode==="multi",c=Os(r('[data-new="inv-a"]'),a),l=Os(r('[data-new="inv-b"]'),a);if(!s||!c)return null;if(o==="forbid")return{type:"st_upsert_invariant",invariant:{id:s,kind:o,forbid:c}};if(o==="precedence"&&l)return{type:"st_upsert_invariant",invariant:{id:s,kind:o,precedence:{target:c,requires:l}}};if(o==="eventually"&&l)return{type:"st_upsert_invariant",invariant:{id:s,kind:o,eventually:{from:c,target:l}}};if(o==="irreversible")return{type:"st_upsert_invariant",invariant:{id:s,kind:o,irreversible:{when:c,...l?{forbid_after:l}:{}}}};return null}case"pm-cycle":return{type:"pm_set_permission",actionIndex:Number(e.dataset.actionIdx),roleId:e.dataset.roleId??"",level:e.dataset.nextLevel??"deny"};case"pm-add-role":{let s=r('[data-new="pm-role-id"]'),o=r('[data-new="pm-role-title"]')||s;if(!s)return null;return{type:"pm_add_role",id:s,title:o}}case"pm-rm-role":return{type:"pm_remove_role",roleId:e.dataset.roleId??""};case"pm-add-act":{let s=r('[data-new="pm-act-name"]');if(!s)return null;return{type:"pm_add_action",action:s}}case"pm-rm-act":return{type:"pm_remove_action",actionIndex:Number(e.dataset.actionIdx)};case"ac-add-sc":return{type:"ac_add_scenario",title:"New scenario",given:"Given precondition",when:"When action runs",then:"Then expected outcome holds"};case"ac-rm-sc":return{type:"ac_remove_scenario",scenarioIndex:Number(e.dataset.sc)};case"ac-add-case":{let s=Number(e.dataset.sc),o=r(`[data-new="ac-id-${s}"]`)||`AC-${Date.now()%1000}`,a=Ls(r(`[data-new="ac-inputs-${s}"]`)),c=r(`[data-new="ac-expected-${s}"]`)||"expected";return{type:"ac_add_case",scenarioIndex:s,id:o,inputs:a,expected:c}}case"ac-rm-case":return{type:"ac_remove_case",scenarioIndex:Number(e.dataset.sc),caseIndex:Number(e.dataset.ci)};default:return null}}function Ns(e,t,n,i){let r=e.querySelector("[data-verify-slot]");if(r)r.innerHTML=vn(t,i.locale,i.readOnly);let s=e.querySelector("[data-dirty-slot]");if(s)s.innerHTML=t.dirty?`<span class="je-badge is-warn">${i.locale==="ja"?"未保存":"unsaved"}</span>`:"";let o=e.querySelector('[data-action="undo"]');if(o)o.disabled=!t.canUndo;let a=e.querySelector('[data-action="redo"]');if(a)a.disabled=!t.canRedo;let c=e.querySelector('[data-action="save"]');if(c)c.disabled=!t.valid;let l=e.querySelector('[data-role="spec-code"]');if(l&&e.activeElement!==l)l.value=t.source;if(n?.type==="decision_table"){let u=hi(n),d=e.querySelector("[data-dt-status-slot]");if(d)d.innerHTML=yi({conflictCount:u.conflictCount,uncoveredCount:u.uncoveredCount,subsumedCount:u.subsumedRows.size},i.locale);for(let f=0;f<n.rules.length;f+=1){let k=e.querySelector(`tr[data-rule-row="${f}"]`);if(!k)continue;let m=u.conflictRows.has(f),p=!m&&u.subsumedRows.has(f);k.classList.toggle("is-conflict",m),k.classList.toggle("is-subsumed",p);let y=k.querySelector(`[data-row-gutter="${f}"]`);if(y)y.innerHTML=ki(f,m,p)}n.conditions.forEach((f,k)=>{let m=e.querySelector(`input[data-op="dt-domain"][data-col-idx="${k}"]`);if(m)m.dataset.col=f;let p=`je-dl-${n.id}-${k}`,y=n.condition_domains?.[f],h=e.querySelector(`datalist[data-dl-col="${k}"]`);if(y&&y.length>0){if(!h)h=document.createElement("datalist"),h.id=p,h.dataset.dlCol=String(k),e.querySelector('[data-editor-kind="decision_table"]')?.append(h);h.innerHTML=[...y,"*"].map((g)=>`<option value="${g.replaceAll("&","&amp;").replaceAll('"',"&quot;")}"></option>`).join("");for(let g of e.querySelectorAll(`input[data-op="dt-cell"][data-col="${k}"]`))g.setAttribute("list",p)}else if(h){h.remove();for(let g of e.querySelectorAll(`input[data-op="dt-cell"][data-col="${k}"]`))g.removeAttribute("list")}})}else if(n?.type==="state_transitions"){let u=e.querySelector("[data-svg-preview]");if(u)u.innerHTML=yn(n,{theme:i.theme,highlightIssues:!0})}}function Ks(e){if(e.key!=="Enter")return!1;let t=e.target;if(!t?.dataset.new)return!1;let i=t.closest(".je-inline-form")?.querySelector("button[data-action]");if(!i)return!1;return e.preventDefault(),i.click(),!0}var Vs=typeof HTMLElement<"u"?HTMLElement:class{};class Fs extends Vs{static observedAttributes=["locale","theme","mode","read-only","hide-actions","spec-key","block-id"];_session=null;_unsub=null;_block=null;_siblingBlocks;_relatedDocs;_source=null;_mode="visual";_activeAxisId;_shadow=null;_container=null;_composing=!1;_inPlaceUpdate=!1;constructor(){super();if(typeof this.attachShadow==="function"){this._shadow=this.attachShadow({mode:"open"});let e=document.createElement("style");e.textContent=vi,this._container=document.createElement("div"),this._shadow.append(e,this._container),this._shadow.addEventListener("compositionstart",()=>{this._composing=!0}),this._shadow.addEventListener("compositionend",(t)=>{this._composing=!1,this.onTextInput(t)}),this._shadow.addEventListener("input",(t)=>{if(this._composing||typeof InputEvent<"u"&&t instanceof InputEvent&&t.isComposing)return;this.onTextInput(t)}),this._shadow.addEventListener("change",(t)=>this.onChange(t)),this._shadow.addEventListener("click",(t)=>this.onClick(t)),this._shadow.addEventListener("keydown",(t)=>{if(t instanceof KeyboardEvent)Ks(t)})}}get block(){return this._session?.getState().block??this._block}set block(e){this._block=e,this._source=null,this.initSession()}get siblingBlocks(){return this._siblingBlocks}set siblingBlocks(e){if(this._siblingBlocks=e,this._block)this.initSession()}get relatedDocs(){return this._relatedDocs}set relatedDocs(e){if(this._relatedDocs=e,this._block)this.initSession()}get source(){return this._session?.getState().source??this._source}set source(e){if(this._source=e,e){let t=ve(e,{allowTbd:!0}),n=this.getAttribute("block-id"),i=(n?t.document?.blocks.find((r)=>r.id===n):void 0)??t.document?.blocks[0]??null;if(this._block=i,t.document&&i)this._siblingBlocks=t.document.blocks.filter((r)=>r.id!==i.id);this.initSession(t.document?.spec_key)}}getState(){return this._session?.getState()??null}connectedCallback(){this.ensureSubscribed(),this.render()}disconnectedCallback(){this._unsub?.(),this._unsub=null}attributeChangedCallback(e,t,n){if(e==="mode"&&(n==="visual"||n==="code"))this._mode=n;if(e==="locale"||e==="spec-key"){if(this._block)this.initSession();return}this.render()}getLocale(){return this.getAttribute("locale")==="ja"?"ja":"en"}getTheme(){return this.getAttribute("theme")==="dark"?"dark":"light"}ensureSubscribed(){if(!this._session||this._unsub)return;this._unsub=this._session.subscribe((e)=>{if(this._inPlaceUpdate&&this._shadow)Ns(this._shadow,e,e.block,{locale:this.getLocale(),theme:this.getTheme(),readOnly:this.hasAttribute("read-only")});else this.render();this.emitChange(e)})}initSession(e){if(this._unsub?.(),this._unsub=null,!this._block){this._session=null,this.render();return}this._session=Ts(this._block,{locale:this.getLocale(),specKey:this.getAttribute("spec-key")??e??"BLOCK-EDIT",siblingBlocks:this._siblingBlocks,relatedDocs:this._relatedDocs}),this.ensureSubscribed(),this.render()}emitChange(e){let t={block:e.block,blockId:e.block.id,source:e.source,blockSource:e.blockSource,valid:e.valid,warnings:e.warnings,certificate:e.certificate,repairs:e.repairs,behaviorDiff:e.behaviorDiff,dirty:e.dirty};this.dispatchEvent(new CustomEvent("jiku-change",{detail:t,bubbles:!0,composed:!0}))}onTextInput(e){if(!this._session||this.hasAttribute("read-only"))return;let t=e.target;if(!(t instanceof HTMLInputElement))return;let n=bn(t,this._session.getState().block);if(!n)return;this._inPlaceUpdate=!0;try{this._session.dispatch(n)}finally{this._inPlaceUpdate=!1}}onChange(e){if(!this._session||this.hasAttribute("read-only"))return;let t=e.target;if(!(t instanceof HTMLInputElement||t instanceof HTMLSelectElement))return;let n=bn(t,this._session.getState().block);if(!n)return;if(t instanceof HTMLInputElement){this._inPlaceUpdate=!0;try{this._session.dispatch(n)}finally{this._inPlaceUpdate=!1}return}this._session.dispatch(n)}onClick(e){if(!this._session||!this._shadow)return;let t=e.target?.closest("[data-action]");if(!t)return;let n=t.dataset.action;if(n==="set-mode"){let r=t.dataset.mode;if(r==="visual"||r==="code")this._mode=r,this.render();return}if(n==="st-select-axis"){this._activeAxisId=t.dataset.axisId,this.render();return}if(this.hasAttribute("read-only"))return;if(n==="undo"){this._session.undo();return}if(n==="redo"){this._session.redo();return}if(n==="apply-repair"){let r=t.dataset.repairId;if(r)this._session.applyRepair(r);return}if(n==="apply-block-code"){let r=this._shadow.querySelector('[data-role="block-code"]');if(r)this._session.replaceFromText(r.value);return}if(n==="save"){let r=this._session.markSaved(),s={block:r.block,blockId:r.block.id,source:r.source,blockSource:r.blockSource,certificate:r.certificate};this.dispatchEvent(new CustomEvent("jiku-save",{detail:s,bubbles:!0,composed:!0}));return}if(n==="cancel"){let r=this._session.getState().block.id;this._session.reset(),this.dispatchEvent(new CustomEvent("jiku-cancel",{detail:{blockId:r},bubbles:!0,composed:!0}));return}let i=Ps(t,this._shadow,this._session.getState().block);if(i)this._session.dispatch(i)}render(){if(!this._container)return;if(!this._session){this._container.innerHTML="";return}this._container.innerHTML=Ms(this._session.getState(),{locale:this.getLocale(),theme:this.getTheme(),mode:this._mode,readOnly:this.hasAttribute("read-only"),hideActions:this.hasAttribute("hide-actions"),activeAxisId:this._activeAxisId})}}class qs extends Vs{static observedAttributes=["locale","theme","mode","read-only","hide-actions","hide-mode-switch","file-path"];_session=null;_unsub=null;_source="";_baselineSource;_mode="visual";_activeAxisId;_shadow=null;_container=null;_composing=!1;_inPlaceUpdate=!1;constructor(){super();if(typeof this.attachShadow==="function"){this._shadow=this.attachShadow({mode:"open"});let e=document.createElement("style");e.textContent=vi,this._container=document.createElement("div"),this._shadow.append(e,this._container),this._shadow.addEventListener("compositionstart",()=>{this._composing=!0}),this._shadow.addEventListener("compositionend",(t)=>{this._composing=!1,this.onTextInput(t)}),this._shadow.addEventListener("input",(t)=>{if(this._composing||typeof InputEvent<"u"&&t instanceof InputEvent&&t.isComposing)return;this.onTextInput(t)}),this._shadow.addEventListener("change",(t)=>this.onChange(t)),this._shadow.addEventListener("click",(t)=>this.onClick(t)),this._shadow.addEventListener("keydown",(t)=>{if(t instanceof KeyboardEvent)Ks(t)})}}get source(){return this._session?.getState().source??this._source}set source(e){if(this._session&&this._session.getState().source===e)return;this._source=e,this.initSession()}get baselineSource(){return this._baselineSource}set baselineSource(e){if(this._baselineSource===e)return;if(this._baselineSource=e,this._source)this.initSession()}getState(){return this._session?.getState()??null}selectBlock(e){this._activeAxisId=void 0,this._session?.selectBlock(e)}connectedCallback(){this.ensureSubscribed(),this.render()}disconnectedCallback(){this._unsub?.(),this._unsub=null}attributeChangedCallback(e,t,n){if(e==="mode"&&(n==="visual"||n==="split"||n==="code"))this._mode=n;if(e==="locale"||e==="file-path"){if(this._source)this.initSession();return}this.render()}getLocale(){return this.getAttribute("locale")==="ja"?"ja":"en"}getTheme(){return this.getAttribute("theme")==="dark"?"dark":"light"}ensureSubscribed(){if(!this._session||this._unsub)return;this._unsub=this._session.subscribe((e)=>{if(this._source=e.source,this._inPlaceUpdate&&this._shadow)Ns(this._shadow,e,this.currentBlock(e),{locale:this.getLocale(),theme:this.getTheme(),readOnly:this.hasAttribute("read-only")});else this.render();this.emitChange(e)})}initSession(){if(this._unsub?.(),this._unsub=null,!this._source){this._session=null,this.render();return}this._session=Ds(this._source,{locale:this.getLocale(),filePath:this.getAttribute("file-path")??void 0,baselineSource:this._baselineSource}),this.ensureSubscribed(),this.render()}emitChange(e){let t={source:e.source,document:e.document,selectedBlockId:e.selectedBlockId,valid:e.valid,warnings:e.warnings,certificate:e.certificate,repairs:e.repairs,behaviorDiff:e.behaviorDiff,dirty:e.dirty};this.dispatchEvent(new CustomEvent("jiku-change",{detail:t,bubbles:!0,composed:!0}))}currentBlock(e){let t=e??this._session?.getState(),n=t?.document??t?.draftDocument;if(!n)return;return n.blocks.find((i)=>i.id===t?.selectedBlockId)??n.blocks[0]}onTextInput(e){if(!this._session||this.hasAttribute("read-only"))return;let t=this.currentBlock();if(!t)return;let n=e.target;if(!(n instanceof HTMLInputElement))return;let i=bn(n,t);if(!i)return;this._inPlaceUpdate=!0;try{this._session.dispatchBlockOp(t.id,i)}finally{this._inPlaceUpdate=!1}}onChange(e){if(!this._session||this.hasAttribute("read-only"))return;let t=this.currentBlock();if(!t)return;let n=e.target;if(!(n instanceof HTMLInputElement||n instanceof HTMLSelectElement))return;let i=bn(n,t);if(!i)return;if(n instanceof HTMLInputElement){this._inPlaceUpdate=!0;try{this._session.dispatchBlockOp(t.id,i)}finally{this._inPlaceUpdate=!1}return}this._session.dispatchBlockOp(t.id,i)}onClick(e){if(!this._session||!this._shadow)return;let t=e.target?.closest("[data-action]");if(!t)return;let n=t.dataset.action;if(n==="set-mode"){let s=t.dataset.mode;if(s==="visual"||s==="split"||s==="code")this._mode=s,this.render();return}if(n==="select-block"){let s=t.dataset.blockId??null;this._activeAxisId=void 0,this._session.selectBlock(s);return}if(n==="st-select-axis"){this._activeAxisId=t.dataset.axisId,this.render();return}if(this.hasAttribute("read-only"))return;if(n==="format"){this._session.format();return}if(n==="undo"){this._session.undo();return}if(n==="redo"){this._session.redo();return}if(n==="apply-repair"){let s=t.dataset.repairId;if(s)this._session.applyRepair(s);return}if(n==="apply-spec-code"){let s=this._shadow.querySelector('[data-role="spec-code"]');if(s)this._session.setSource(s.value);return}if(n==="apply-block-code"){let s=this._shadow.querySelector('[data-role="block-code"]');if(s)this._session.setSource(s.value);return}if(n==="save"){let s=this._session.markSaved(),o={source:s.source,document:s.document,certificate:s.certificate};this.dispatchEvent(new CustomEvent("jiku-save",{detail:o,bubbles:!0,composed:!0}));return}let i=this.currentBlock();if(!i)return;let r=Ps(t,this._shadow,i);if(r)this._session.dispatchBlockOp(i.id,r)}render(){if(!this._container)return;if(!this._session){this._container.innerHTML="";return}this._container.innerHTML=Bs(this._session.getState(),{locale:this.getLocale(),theme:this.getTheme(),mode:this._mode,readOnly:this.hasAttribute("read-only"),hideActions:this.hasAttribute("hide-actions"),hideModeSwitch:this.hasAttribute("hide-mode-switch"),filePath:this.getAttribute("file-path")??void 0,activeAxisId:this._activeAxisId})}}function zs(){if(typeof customElements>"u")return{blockTag:"jiku-block-editor",specTag:"jiku-spec-editor",registered:!1};if(!customElements.get("jiku-block-editor"))customElements.define("jiku-block-editor",Fs);if(!customElements.get("jiku-spec-editor"))customElements.define("jiku-spec-editor",qs);return{blockTag:"jiku-block-editor",specTag:"jiku-spec-editor",registered:!0}}function xn(e){return e.replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;")}function Us(e){return document.querySelector(`meta[name="${e}"]`)?.content??""}async function Ws(){let e=document.getElementById("jiku-studio-app");if(!e)return;let t=Us("jiku-studio-token"),n=Us("jiku-studio-locale")==="ja"?"ja":"en",i=window.matchMedia?.("(prefers-color-scheme: dark)").matches?"dark":"light",r=document.getElementById("studio-status"),s=(E,S="info")=>{let I=document.getElementById("studio-toast");if(!I)return;I.textContent=E,I.dataset.tone=S,I.hidden=!1,window.clearTimeout(Number(I.dataset.timer??"0"));let L=window.setTimeout(()=>{I.hidden=!0},3200);I.dataset.timer=String(L)};try{await En("/assets/jiku_wasm.wasm"),zs()}catch(E){let S=E instanceof Error?E.message:String(E);if(r)r.textContent=`WASM init failed: ${S}`;return}let o=[],a="workspace",c=null,l=!1,u="",d=null,f=(E,S)=>n==="ja"?E:S,k=()=>{if(document.documentElement.dataset.theme=i,d)d.setAttribute("theme",i);let E=document.getElementById("studio-theme-btn");if(E)E.textContent=i==="dark"?"☀ Light":"☾ Dark"},m=()=>{if(d)d.setAttribute("locale",n);let E=document.getElementById("studio-lang-btn");if(E)E.textContent=n==="ja"?"EN":"日本語";let S=document.getElementById("studio-filter");if(S)S.placeholder=f("ファイルを絞り込み...","Filter specs...");let I=document.getElementById("studio-new-btn");if(I)I.textContent=f("+ 新規作成","+ New Spec")},p=()=>{let E=document.getElementById("studio-file-list"),S=document.getElementById("studio-file-count"),I=document.getElementById("studio-root-name");if(I)I.textContent=a;if(!E)return;let L=u.trim().toLowerCase(),G=L?o.filter((U)=>U.path.toLowerCase().includes(L)):o;if(S)S.textContent=String(G.length);if(G.length===0){E.innerHTML=`<div class="st-empty-list">${xn(f("該当する .jiku / Markdown 仕様ファイルがありません。","No matching .jiku or Markdown spec files."))}</div>`;return}E.innerHTML=G.map((U)=>{let Ie=U.path===c,_e=U.kind==="markdown"?".md":".jiku",_t=Ie&&l?'<span class="st-dirty-dot" title="unsaved">●</span>':"";return`<button type="button" class="st-file-item${Ie?" is-active":""}" data-file-path="${xn(U.path)}">
          <span class="st-file-name">${xn(U.path)}</span>
          <span class="st-file-meta">${_t}<span class="st-kind">${_e}</span></span>
        </button>`}).join("")},y=async()=>{let E=await fetch("/api/files");if(!E.ok)throw Error(`HTTP ${E.status}`);let S=await E.json();o=S.files,a=S.rootName,p()},h=async(E,S)=>{let I=await fetch("/api/file",{method:"POST",headers:{"Content-Type":"application/json","X-Jiku-Studio-Token":t},body:JSON.stringify({path:E,source:S})});if(!I.ok){let L=await I.json().catch(()=>({}));s(L.error??`Save failed (${I.status})`,"error");return}l=!1,p(),s(f(`保存しました: ${E}`,`Saved: ${E}`),"ok")},g=async(E)=>{let S=document.getElementById("studio-main");if(!S)return;let I=await fetch(`/api/file?path=${encodeURIComponent(E)}`);if(!I.ok){let G=await I.json().catch(()=>({}));s(G.error??`Failed to load ${E}`,"error");return}let L=await I.json();c=L.path,l=!1,d=document.createElement("jiku-spec-editor"),d.setAttribute("locale",n),d.setAttribute("theme",i),d.setAttribute("file-path",L.path),d.setAttribute("mode","visual"),d.baselineSource=L.baselineSource??void 0,d.source=L.source,d.addEventListener("jiku-change",(G)=>{let U=G.detail;if(!U)return;if(l!==U.dirty)l=U.dirty,p()}),d.addEventListener("jiku-save",(G)=>{let U=G.detail;if(!U||!c)return;h(c,U.source)}),S.replaceChildren(d),p()};e.innerHTML=`
    <header class="st-header">
      <div class="st-brand">
        <span class="st-logo">Jiku</span>
        <span class="st-sub">Studio</span>
        <span id="studio-root-name" class="st-root-pill">workspace</span>
      </div>
      <div class="st-header-actions">
        <button type="button" id="studio-new-btn" class="st-btn is-primary"></button>
        <button type="button" id="studio-lang-btn" class="st-btn"></button>
        <button type="button" id="studio-theme-btn" class="st-btn"></button>
      </div>
    </header>
    <div id="studio-new-bar" class="st-new-bar" hidden>
      <input id="studio-new-path" class="st-input" type="text" placeholder="specs/shipping.jiku"/>
      <select id="studio-new-tpl" class="st-input">
        <option value="decision_table">decision_table</option>
        <option value="state_transitions">state_transitions</option>
        <option value="permission_matrix">permission_matrix</option>
      </select>
      <button type="button" id="studio-create-confirm" class="st-btn is-primary">Create</button>
      <button type="button" id="studio-create-cancel" class="st-btn">Cancel</button>
    </div>
    <div class="st-layout">
      <aside class="st-sidebar">
        <div class="st-sidebar-head">
          <input id="studio-filter" class="st-input" type="search"/>
          <span id="studio-file-count" class="st-count">0</span>
        </div>
        <div id="studio-file-list" class="st-file-list"></div>
      </aside>
      <main id="studio-main" class="st-main">
        <div class="st-placeholder">${xn(f("左の一覧から仕様ファイルを選択してください。","Select a spec file from the sidebar to start editing."))}</div>
      </main>
    </div>
    <div id="studio-toast" class="st-toast" role="status" aria-live="polite" hidden></div>
  `,k(),m(),document.getElementById("studio-theme-btn")?.addEventListener("click",()=>{i=i==="dark"?"light":"dark",k()}),document.getElementById("studio-lang-btn")?.addEventListener("click",()=>{n=n==="ja"?"en":"ja",m(),p()}),document.getElementById("studio-filter")?.addEventListener("input",(E)=>{u=E.target.value,p()});let b=document.getElementById("studio-new-bar"),T=document.getElementById("studio-new-path"),B=document.getElementById("studio-new-tpl");document.getElementById("studio-new-btn")?.addEventListener("click",()=>{if(b.hidden=!b.hidden,!b.hidden)T.focus()}),document.getElementById("studio-create-cancel")?.addEventListener("click",()=>{b.hidden=!0}),document.getElementById("studio-create-confirm")?.addEventListener("click",async()=>{let E=T.value.trim();if(!E)return;let S=await fetch("/api/new",{method:"POST",headers:{"Content-Type":"application/json","X-Jiku-Studio-Token":t},body:JSON.stringify({path:E,template:B.value})});if(!S.ok){let L=await S.json().catch(()=>({}));s(L.error??`Create failed (${S.status})`,"error");return}let I=await S.json();b.hidden=!0,T.value="",await y(),await g(I.path),s(f(`作成しました: ${I.path}`,`Created: ${I.path}`),"ok")}),document.getElementById("studio-file-list")?.addEventListener("click",(E)=>{let I=E.target?.closest("[data-file-path]")?.dataset.filePath;if(!I||I===c)return;g(I)}),window.addEventListener("keydown",(E)=>{if((E.metaKey||E.ctrlKey)&&E.key.toLowerCase()==="s"){if(E.preventDefault(),!c||!d)return;let S=d.getState();if(!S||!S.valid){s(f("エラーがあるため保存できません。","Fix diagnostics before saving."),"error");return}h(c,S.source)}});try{await y();let E=o[0];if(E)await g(E.path)}catch(E){let S=E instanceof Error?E.message:String(E);s(S,"error")}}if(typeof document<"u")if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",()=>void Ws());else Ws();
