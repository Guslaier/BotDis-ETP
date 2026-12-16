import{c as o,j as r}from"./index-CvONao8C.js";import{r as y,a as u}from"./react-vendor-cxkclgJA.js";/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const p=[["path",{d:"M3 12a9 9 0 1 0 18 0a9 9 0 0 0 -18 0",key:"svg-0"}],["path",{d:"M12 7v5l3 3",key:"svg-1"}]],w=o("outline","clock","Clock",p);/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const m=[["path",{d:"M3 9a1 1 0 0 1 1 -1h16a1 1 0 0 1 1 1v2a1 1 0 0 1 -1 1h-16a1 1 0 0 1 -1 -1l0 -2",key:"svg-0"}],["path",{d:"M12 8l0 13",key:"svg-1"}],["path",{d:"M19 12v7a2 2 0 0 1 -2 2h-10a2 2 0 0 1 -2 -2v-7",key:"svg-2"}],["path",{d:"M7.5 8a2.5 2.5 0 0 1 0 -5a4.8 8 0 0 1 4.5 5a4.8 8 0 0 1 4.5 -5a2.5 2.5 0 0 1 0 5",key:"svg-3"}]],x=o("outline","gift","Gift",m);/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const h=[["path",{d:"M3 10a7 7 0 1 0 14 0a7 7 0 1 0 -14 0",key:"svg-0"}],["path",{d:"M21 21l-6 -6",key:"svg-1"}]],b=o("outline","search","Search",h);/**
 * @license @tabler/icons-react v3.51.0 - MIT
 *
 * This source code is licensed under the MIT license.
 * See the LICENSE file in the root directory of this source tree.
 */const f=[["path",{d:"M5 7a4 4 0 1 0 8 0a4 4 0 1 0 -8 0",key:"svg-0"}],["path",{d:"M3 21v-2a4 4 0 0 1 4 -4h4a4 4 0 0 1 4 4v2",key:"svg-1"}],["path",{d:"M16 3.13a4 4 0 0 1 0 7.75",key:"svg-2"}],["path",{d:"M21 21v-2a4 4 0 0 0 -3 -3.85",key:"svg-3"}]],M=o("outline","users","Users",f);function E({isOpen:a=!0,onClose:t,children:s,backdropStyle:c={},style:d={},className:l=""}){return y.useEffect(()=>{if(!a)return;const e=document.body.style.overflow,i=document.documentElement.style.overflow;document.body.style.overflow="hidden",document.documentElement.style.overflow="hidden";const n=v=>{v.key==="Escape"&&t&&t()};return window.addEventListener("keydown",n),()=>{document.body.style.overflow=e,document.documentElement.style.overflow=i,window.removeEventListener("keydown",n)}},[a,t]),a?u.createPortal(r.jsx("div",{className:`modal-portal-overlay ${l}`,style:{position:"fixed",top:0,left:0,right:0,bottom:0,width:"100vw",height:"100vh",background:"rgba(5, 7, 12, 0.84)",backdropFilter:"blur(10px)",WebkitBackdropFilter:"blur(10px)",display:"flex",alignItems:"center",justifyContent:"center",zIndex:9999,padding:16,overflowY:"auto",boxSizing:"border-box",...c},onClick:e=>{e.target===e.currentTarget&&t&&t()},children:r.jsx("div",{style:{margin:"auto",display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",maxWidth:"100%",...d},onClick:e=>e.stopPropagation(),children:s})}),document.body):null}export{w as I,E as M,x as a,b,M as c};
