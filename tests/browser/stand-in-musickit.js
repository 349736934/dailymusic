// Stands in for Apple's MusicKit in tests: same calls, a tiny made-up catalog, no sound and no network.
(function(){
 function art(n){return {url:'https://is1-ssl.mzstatic.com/image/thumb/'+n+'/{w}x{h}bb.jpg'};}
 function S(id,n,a,t){return {id:id,type:t||'songs',attributes:{name:n,artistName:a,albumName:'Album '+n,durationInMillis:200000,artwork:art(id),playParams:{id:id},previews:[{url:'https://audio-ssl.itunes.apple.com/p/'+id+'.m4a'}]}};}
 var cat=[S('1','晴天','周杰伦'),S('2','Sunny Day','Jay Chou'),S('3','愿与愁','林俊杰')], L={}, st=0,time=0,auth=localStorage.getItem('mk')==='1',log=window.__mk=[];
 var PS={none:0,loading:1,playing:2,paused:3,stopped:4,ended:5,seeking:6,waiting:8,stalled:9,completed:10};
 setInterval(function(){if(st===2)time+=0.25;},250);
 function fire(e){(L[e]||[]).forEach(function(f){f({});});}
 function set(s){st=s;fire('playbackStateDidChange');}
 var data=function(p,q){log.push([p,q]);
  if(/search$/.test(p)){ if(/stations/.test(q.types)) return {results:{stations:{data:[{id:'ra.1',type:'stations',attributes:{name:q.term,artwork:art('r')}}]}}}; return {results:{songs:{data:cat,next:'x'},artists:{data:[{id:'77',type:'artists',attributes:{name:'周杰伦',artwork:art('a')}}]}}};}
  if(/me\/account/.test(p)) return {meta:{subscription:{active:true}}};
  if(/library\/songs$/.test(p)) return {data:q.offset?[]:cat.map(function(x){return S('i.'+x.id,x.attributes.name,x.attributes.artistName,'library-songs');})};
  if(/library\/playlists$/.test(p)) return {data:[{id:'p.9',type:'library-playlists',attributes:{name:'我的歌单'}}]};
  if(/tracks$/.test(p)) return {data:cat};
  if(/recent|albums|recently/.test(p)) return {data:[{id:'l.5',type:'library-albums',attributes:{name:'叶惠美',artistName:'周杰伦',artwork:art('al')}}]};
  if(/recommendations/.test(p)) return {data:[{attributes:{title:{stringForDisplay:'Made for You'}},relationships:{contents:{data:[{id:'pl.1',type:'playlists',attributes:{name:'Mix',curatorName:'Apple Music'}}]}}}]};
  if(/charts/.test(p)) return {results:{songs:[{name:'Top Songs',data:cat}],albums:[{name:'Top Albums',data:[]}]}};
  if(/catalog\/(cn|tw|hk)\/songs/.test(p)) return {data:[{attributes:{name:'晴天',artistName:'周杰伦',albumName:'葉惠美'}}]};
  if(/artists/.test(p)) return {data:/view/.test(p)?(/songs/.test(p)?cat:[]):[{id:'77',type:'artists',attributes:{name:'周杰伦'}}]};
  return {data:[]};};
 var m={get isAuthorized(){return auth;},storefrontId:'ca',get playbackState(){return st;},get currentPlaybackTime(){return time;},nowPlayingItem:null,
  addEventListener:function(e,f){(L[e]=L[e]||[]).push(f);},
  authorize:async function(){auth=true;localStorage.setItem('mk','1');fire('authorizationStatusDidChange');return 'tok';},
  unauthorize:async function(){auth=false;localStorage.removeItem('mk');fire('authorizationStatusDidChange');},
  api:{music:async function(p,q){return {data:data(p,q||{})};}},
  setQueue:async function(o){log.push(['setQueue',o]);time=0;},play:async function(){log.push(['play']);await new Promise(r=>setTimeout(r,150));set(2);},pause:async function(){log.push(['pause']);set(3);},stop:async function(){log.push(['stop']);set(4);},seekToTime:async function(t){log.push(['seek',t]);time=t;}};
 if(window.__m) window.__m(m);
 window.MusicKit={PlaybackStates:PS,configure:async function(c){window.__cfg=c;return m;},getInstance:function(){return m;}};
 document.dispatchEvent(new Event('musickitloaded'));
})();
