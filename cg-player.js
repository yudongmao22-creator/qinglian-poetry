const movieFor = id => `./assets/cg-motion/${id}.mp4`;
const posterFor = id => `./assets/cg/${id}.webp`;

// Each scene owns its video element. A retired element can never paint over a
// newer scene, even when its old play() promise settles after cancellation.
export function createCGPlayer({video:initialVideo,poster,frame,button,replayButton,status,reducedMotion=false,onRestoreMotion,compact=false}={}) {
  let video=initialVideo, scene=null, visible=false, reduced=Boolean(reducedMotion), motionLocked=reduced;
  let playing=false, ready=false, pending=false, manualPaused=false, blocked=false, failed=false;
  let generation=0, destroyed=false, removers=[], retireBeforePlay=false, flight=null;
  const controlRemovers=[];

  function update() {
    frame.dataset.cgState=reduced||motionLocked?'static':playing?'playing':pending?'loading':failed?'error':'paused';
    frame.classList.toggle('cg-film-ready',ready&&!reduced&&!motionLocked);
    if(button){
      button.textContent=reduced||motionLocked?(compact?'恢复动效':'恢复动效并播放'):pending?'取消播放':playing?'暂停诗境':manualPaused&&ready?'继续观景':failed||blocked?'开始观景':'播放诗境';
      button.setAttribute('aria-pressed',String(playing));
      button.disabled=!scene;
    }
    if(replayButton)replayButton.disabled=!scene;
  }
  function message(value='') { if(status){status.textContent=value;status.hidden=!value;} }
  function pauseElement(element) { if(element.getAttribute('src')){try{element.pause();}catch{}} }
  function removeMediaListeners(){removers.forEach(remove=>remove());removers=[];}
  function invalidate() {
    generation++;
    if(flight&&!flight.settled)retireBeforePlay=true;
    pending=false;playing=false;
    pauseElement(video);
  }
  function replaceVideo() {
    const old=video;
    removeMediaListeners();pauseElement(old);
    video=old.cloneNode(false);
    video.removeAttribute('src');video.removeAttribute('poster');
    video.preload='none';video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=true;
    old.replaceWith(video);
    // Removing src and loading cancels the old resource request as well as
    // pausing it. Browsers reject its outstanding play promise with AbortError.
    if(old.hasAttribute('src')){old.removeAttribute('src');try{old.load();}catch{}}
    ready=false;retireBeforePlay=false;flight=null;
  }
  function allowed(){return !destroyed&&visible&&scene&&!reduced&&!motionLocked&&!manualPaused;}
  function current(element,token){return !destroyed&&element===video&&token===generation;}
  function bindMedia() {
    removeMediaListeners();
    const element=video, token=generation;
    function listen(type,handler){element.addEventListener(type,handler);removers.push(()=>element.removeEventListener(type,handler));}
    function usable(){return current(element,token)&&element.getAttribute('src')===movieFor(scene.id);}
    function reveal(){if(usable()&&allowed()&&element.readyState>=2){ready=true;update();}}
    listen('loadeddata',reveal);listen('canplay',reveal);
    listen('playing',()=>{
      if(!usable()||!allowed()){pauseElement(element);return;}
      playing=true;pending=false;blocked=false;failed=false;message();reveal();update();
    });
    listen('pause',()=>{if(usable()){playing=false;pending=false;update();}});
    listen('error',()=>{
      if(!usable())return;
      invalidate();ready=false;failed=true;blocked=true;
      message('诗境暂未播放，可点击“开始观景”重试；画面与诗文仍可欣赏。');update();
    });
  }
  function ensureSource() {
    if(retireBeforePlay)replaceVideo();
    if(!video.getAttribute('src')){
      video.setAttribute('poster',posterFor(scene.id));
      video.preload='auto';video.setAttribute('src',movieFor(scene.id));
      bindMedia();
      try{video.load();}catch{}
    }else bindMedia();
  }
  function requestPlay({user=false,restart=false}={}) {
    if(destroyed||!scene)return Promise.resolve(false);
    if(user&&(reduced||motionLocked)){
      onRestoreMotion?.();
      if(reduced||motionLocked){message('当前为静态赏景，恢复动效后可播放诗境。');update();return Promise.resolve(false);}
    }
    if(user){manualPaused=false;blocked=false;if(failed){invalidate();replaceVideo();failed=false;}}
    if(!allowed()||blocked)return Promise.resolve(false);
    if(pending&&!restart)return Promise.resolve(false);
    if(playing&&!restart)return Promise.resolve(true);
    if(restart){invalidate();if(retireBeforePlay)replaceVideo();}
    ensureSource();
    if(restart){try{video.currentTime=0;}catch{}}
    const element=video, token=generation;
    const request={settled:false};flight=request;
    pending=true;message('诗境正在展开，画面就绪后开始播放。');update();
    let result;
    try{result=element.play();}catch(error){result=Promise.reject(error);}
    return Promise.resolve(result).then(()=>{
      request.settled=true;
      if(!current(element,token)||!allowed()){try{element.pause();}catch{}return false;}
      pending=false;playing=!element.paused;blocked=false;failed=false;
      if(element.readyState>=2)ready=true;
      message(playing?'':'点击“播放诗境”开始观景。');update();return playing;
    },error=>{
      request.settled=true;
      if(!current(element,token)||!allowed())return false;
      pending=false;playing=false;blocked=true;ready=false;
      failed=error?.name!=='NotAllowedError'&&error?.name!=='AbortError';
      message(error?.name==='NotAllowedError'?'浏览器正等待你的点击，请按“开始观景”播放。':'诗境暂未播放，可点击“开始观景”重试；画面与诗文仍可欣赏。');
      update();return false;
    });
  }
  function pause({manual=true}={}) {
    if(manual)manualPaused=true;
    invalidate();bindMedia();
    if(reduced||motionLocked)message('已切换静态赏景。');
    else if(manual)message('诗境已暂停，可随时继续观景。');
    else if(!blocked)message();
    update();
  }
  function setScene(item) {
    if(destroyed)return;
    const next=typeof item==='string'?{id:item,description:''}:item;
    if(!next?.id)return;
    if(scene?.id===next.id){scene=next;poster.alt=next.description||'';video.setAttribute('aria-label',next.description||'诗境动画');return;}
    invalidate();replaceVideo();scene=next;manualPaused=false;blocked=false;failed=false;ready=false;
    poster.hidden=false;poster.src=posterFor(scene.id);poster.alt=scene.description||'';
    video.setAttribute('poster',posterFor(scene.id));video.setAttribute('aria-label',scene.description||'诗境动画');
    message(reduced||motionLocked?'静态赏景 · 恢复动效后可播放诗境。':'');update();
    if(allowed())void requestPlay();
  }
  function setVisible(value) {
    const next=Boolean(value);
    if(visible===next){if(next&&allowed()&&!blocked&&!playing&&!pending)void requestPlay();return;}
    visible=next;
    if(!visible){pause({manual:false});return;}
    if(allowed()&&!blocked)void requestPlay();else update();
  }
  function setReducedMotion(value,{explicit=false}={}) {
    reduced=Boolean(value);
    if(reduced){motionLocked=true;pause({manual:false});ready=false;update();}
    else if(explicit){motionLocked=false;message();update();if(allowed()&&!blocked)void requestPlay();}
    else update();
  }
  function control(node,type,handler){if(node){node.addEventListener(type,handler);controlRemovers.push(()=>node.removeEventListener(type,handler));}}
  control(button,'click',()=>{if(playing||pending)pause();else void requestPlay({user:true});});
  control(replayButton,'click',()=>{void requestPlay({user:true,restart:true});});
  video.muted=true;video.defaultMuted=true;video.playsInline=true;video.loop=true;video.preload='none';update();
  return {
    setScene,setVisible,setReducedMotion,pause,
    play:()=>requestPlay({user:true}),replay:()=>requestPlay({user:true,restart:true}),
    getVideo:()=>video,
    getState:()=>({scene:scene?.id||null,visible,reduced,motionLocked,playing,pending,ready,manualPaused,blocked,failed}),
    destroy(){visible=false;invalidate();destroyed=true;removeMediaListeners();controlRemovers.forEach(remove=>remove());}
  };
}
