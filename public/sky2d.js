// The original p5 2D sky, kept as the fallback when WebGL is unavailable (or with ?renderer=2d).
import { colors, clamp, reduceMotion } from './shared.js';

export function start2D(root) {
  let active = [];
  window.p5.disableFriendlyErrors=true;
  new window.p5(p=>{
    let backdrop, towers, front, scale;
    let skyGradient;
    const flashes = ['#fff5d2','#efb88a','#e29a8b'];
    function rebuild(){
      for(const layer of [backdrop,towers,front]) layer?.remove();
      p.randomSeed(38);p.noiseSeed(38);
      const {width:w,height:h}=p;
      scale = Math.min(w,h)/900;
      backdrop=p.createGraphics(w,h);towers=p.createGraphics(w,h);front=p.createGraphics(w,h);
      for(const g of [backdrop,towers,front]) {g.pixelDensity(1);g.noStroke();}
      const ctx=backdrop.drawingContext;
      skyGradient=ctx.createLinearGradient(0,0,0,h);
      for(const [at,color] of [[0,'#dc919e'],[.45,'#f3b39a'],[.75,'#faca9b'],[1,'#e19b87']]) skyGradient.addColorStop(at,color);
      ctx.fillStyle=skyGradient;ctx.fillRect(0,0,w,h);
      const sunX=w*.68,sunY=h*.43,d=Math.min(w*.36,h*.49);
      backdrop.fill('#ffdfa2');backdrop.circle(sunX,sunY,d);
      ctx.save();ctx.beginPath();ctx.arc(sunX,sunY,d/2,0,Math.PI*2);ctx.clip();
      backdrop.fill('#f7c495');
      for(let i=0;i<8;i++) backdrop.rect(sunX-d/2,sunY+d*(.11+i*.046),d, Math.max(1,d*.007*(i+1)));
      ctx.restore();
      for(let i=0;i<Math.min(24000,w*h*.022);i++){
        backdrop.fill(i%3?255:51,i%3?236:30,i%3?211:51,i%3?29:16);
        backdrop.rect(p.random(w),p.random(h),p.random(1,2.8),1);
      }
      const facades=[['#c88a91','#b77e8c'],['#a77488','#966781'],['#785873','#684d68']];
      for(let row=0;row<3;row++){
        const g=towers;
        for(let x=-w*.02;x<w;){
          const bw=p.random(.023,.068)*w, y=h*p.random(.66+row*.045,.78+row*.041);
          const step=bw*p.random(.55,.82), side=bw*.19;
          g.fill(facades[row][1]);g.rect(x+4,y+4,bw,h-y);
          g.fill(facades[row][0]);g.rect(x,y,bw-side,h-y);
          if(p.random()<.45){g.rect(x+bw*.23,y-h*.018,bw*.4,h*.02); if(p.random()<.58)g.rect(x+bw*.4,y-h*.043,Math.max(1,2*scale),h*.029);}
          if(row>0){
            const pitch=Math.max(7,15*scale), slit=Math.max(2,4*scale);
            for(let wx=x+pitch*.5;wx<x+bw-side-2;wx+=pitch)for(let wy=y+pitch*.8;wy<h*.93;wy+=pitch*1.35){
              if(p.random()<.55){g.fill(p.random()<.36?flashes[row]:'#514358');g.rect(wx,wy,slit,slit*1.65);}
            }
          }
          x+=step;
        }
      }
      front.fill('#49394d');front.quad(0,h*.91,w,h*.92,w,h,0,h);
      front.fill('#695066');front.rect(0,h*.873,w,Math.max(3,h*.008));
      front.fill('#edb098');front.rect(0,h*.871,w,Math.max(1,h*.003));
      for(let x=w*.05;x<w;x+=w*.13){front.fill('#523e54');front.rect(x,h*.874,Math.max(3,w*.004),h*.061);}
    }
    p.setup=()=>{p.pixelDensity(1);p.createCanvas(p.windowWidth,p.windowHeight);p.noStroke();rebuild();};
    p.windowResized=()=>{p.resizeCanvas(p.windowWidth,p.windowHeight);rebuild();};
    function clouds(t,w,h){
      for(let i=0;i<6;i++){
        const span=w*.27;
        const x=((w*(.15+i*.247)+t*(i%2?8:15))%(w+span))-span*.7;
        const y=h*(.41+i*.053);
        p.fill(255,233,205,83-i*7);
        p.beginShape();p.vertex(x,y+6*scale);
        p.bezierVertex(x+span*.17,y-span*.014,x+span*.22,y-span*.057,x+span*.51,y-span*.027);
        p.bezierVertex(x+span*.69,y-span*.023,x+span*.79,y+3*scale,x+span,y+5*scale);p.endShape(p.CLOSE);
      }
      if(!reduceMotion.matches){
        p.noFill();p.stroke('#84536b');p.strokeWeight(Math.max(1,2*scale));
        for(let i=0;i<3;i++){
          const x=((w*.42+i*w*.031-t*(11+i))%(w+48)+w+48)%(w+48)-24;
          const y=h*(.37+i*.021)+Math.sin(t*2+i)*2;
          p.arc(x-4*scale,y,9*scale,7*scale,Math.PI,2*Math.PI);p.arc(x+4*scale,y,9*scale,7*scale,Math.PI,2*Math.PI);
        }
        p.noStroke();
      }
    }
    function at(plane,u,w,h){
      const v=clamp(u,0,1), arc=Math.sin(Math.PI*v);
      const wander=Math.sin(v*11+plane.seed)*arc;
      const rise=arc*(.39+plane.power*.15);
      return [w*(.5+plane.dir*(Math.sin(v*3.9)*(.21+Math.abs(plane.angle)*.11)+v*.12)+wander*.042),h*(.855-rise-v*.061+wander*.021)];
    }
    function paper(plane,u,w,h){
      const reduced=reduceMotion.matches;
      const [x,y]=reduced?[w*.5,h*.55]:at(plane,u,w,h);
      const [nx,ny]=at(plane,u+.008,w,h);
      const [bx,by]=at(plane,u-.008,w,h);
      const a=reduced?0:Math.atan2(ny-by,nx-bx);
      const size=Math.max(.45,scale)*(1.28-u*.79);
      if(!reduced) for(let j=15;j>0;j--){
        const prev=u-j*.011;if(prev<0)continue;
        const [tx,ty]=at(plane,prev,w,h);
        p.fill(255,243,212,95-j*5);p.circle(tx,ty,Math.max(1,(4-j*.17)*scale));
      }
      p.push();p.translate(x,y);p.rotate(a);p.scale(size, size*(reduced?1:.77+.23*Math.sin(u*18+plane.seed)**2));
      const [main,soft,dark]=colors[plane.color];
      p.drawingContext.globalAlpha=reduced?clamp((1-u)*5,0,1):clamp((1-u)*10,0,1);
      p.fill(53,28,52,56);p.triangle(27,3,-28,-14,-21,25);
      p.fill(dark);p.quad(29,0,-11,11,-24,13,-17,3);
      p.fill(soft);p.triangle(29,0,-26,-18,-12,1);
      p.fill(main);p.triangle(29,0,-12,1,-24,23);
      p.stroke(255,248,228,170);p.strokeWeight(1.3);p.line(28,0,-12,1);p.pop();
    }
    p.draw=()=>{
      const {width:w,height:h}=p,now=performance.now();
      p.image(backdrop,0,0);clouds(reduceMotion.matches?0:now/1000,w,h);
      for(const plane of active){const u=(now-plane.start)/plane.duration;if(u>=.84&&u<1&&!reduceMotion.matches)paper(plane,u,w,h);}
      p.image(towers,0,0);p.image(front,0,0);
      for(const plane of active){const u=(now-plane.start)/plane.duration;if(u<.84||reduceMotion.matches&&u<1)paper(plane,u,w,h);}
      const remaining=active.filter(plane=>now-plane.start<plane.duration);
      if(remaining.length!==active.length){active=remaining;root.dataset.airborne=active.length;}
    };
  },root);
  return {
    kind: '2d',
    fly(event) {
      if (active.length>=24) active.shift();
      const n = event.n ?? active.length+1;
      active.push({...event,seed:n*2.399,start:performance.now(),duration:4100+3100*event.power,dir:Math.abs(event.angle)>.12?Math.sign(event.angle):n%2?1:-1});
      root.dataset.airborne=active.length;
    }
  };
}
