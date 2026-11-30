// CreatorOS integrations UI helper, loaded by server.js after the main panel.
(function(){
 const add=(container,view,label,icon)=>{if(!container||container.querySelector('[data-view="'+view+'"]'))return;const n=document.createElement("div");n.className="nav";n.dataset.view=view;n.innerHTML=icon+" <b>"+label+"</b>";n.addEventListener("click",()=>{window.show(view);if(view==="social")window.loadSocialStatus?.();if(view==="video")window.loadVideoJobs?.()});container.appendChild(n)};
 function init(){add(document.querySelector("aside.side.navs"),"social","Redes","🔗");add(document.querySelector("aside.side.navs"),"video","Vídeos","🎬");add(document.querySelector(".mobile-nav"),"social","Redes","🔗");add(document.querySelector(".mobile-nav"),"video","Vídeos","🎬");}
 if(document.readyState==="loading")document.addEventListener("DOMContentLoaded",init);else init();
})();
