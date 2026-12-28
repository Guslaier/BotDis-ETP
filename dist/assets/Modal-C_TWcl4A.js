import{c as n,j as r}from"./index-Cj9mH1Fa.js";import{r as v,a as m}from"./react-vendor-cxkclgJA.js";/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const y=[["path",{d:"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0",key:"svg-0"}],["path",{d:"M12 7v5l3 3",key:"svg-1"}]],k=n("outline","clock","Clock",y);/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=[["path",{d:"M3 9a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1l0 -2",key:"svg-0"}],["path",{d:"M12 8l0 13",key:"svg-1"}],["path",{d:"M19 12v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-7",key:"svg-2"}],["path",{d:"M7.5 8a2.5 2.5 0 0 1 0 -5a4.8 8 0 0 1 4.5 5a4.8 8 0 0 1 4.5 -5a2.5 2.5 0 0 1 0 5",key:"svg-3"}]],w=n("outline","gift","Gift",f);/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=[["path",{d:"M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0",key:"svg-0"}],["path",{d:"M21 21l-6 -6",key:"svg-1"}]],x=n("outline","search","Search",p);function b({isOpen:o=!0,onClose:t,children:c,backdropStyle:d={},style:l={},className:i=""}){return v.useEffect(()=>{if(!o)return;const e=document.body.style.overflow,s=document.documentElement.style.overflow;document.body.style.overflow="hidden",document.documentElement.style.overflow="hidden";const a=u=>{u.key==="Escape"&&t&&t()};return window.addEventListener("keydown",a),()=>{document.body.style.overflow=e,document.documentElement.style.overflow=s,window.removeEventListener("keydown",a)}},[o,t]),o?m.createPortal(r.jsx("div",{className:`modal-portal-overlay ${i}`,style:{position:"fixed",top:0,left:0,right:0,bottom:0,width:"100vw",height:"100vh",background:"rgba(5, 7, 12, 0.84)",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:9999,padding:16,overflowY:"auto",boxSizing:"border-box",...d},onClick:e=>{e.target===e.currentTarget&&t&&t()},children:r.jsx("div",{style:{margin:"auto",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",maxWidth:"100%",...l},onClick:e=>e.stopPropagation(),children:c})}),document.body):null}export{k as I,b as M,w as a,x as b};
