const MAX_SCENES=12,MIN_SCENES=2;
function text(value,max){return String(value??"").trim().slice(0,max)}
function normalizeScript(input){
 if(!input||typeof input!=="object"||!Array.isArray(input.scenes)||input.scenes.length<MIN_SCENES||input.scenes.length>MAX_SCENES)throw new Error("Script must contain 2-12 scenes");
 const scenes=input.scenes.map((scene,index)=>({
  narration:text(scene?.narration,3000),
  visual:text(scene?.image_prompt||scene?.visual||scene?.narration,4000),
  caption:text(scene?.caption||scene?.on_screen_text||scene?.narration,500)
 }));
 if(scenes.some(scene=>!scene.narration||!scene.visual))throw new Error("Script has invalid scenes");
 return {title:text(input.title,200)||"CreatorOS video",scenes};
}
module.exports={normalizeScript};
