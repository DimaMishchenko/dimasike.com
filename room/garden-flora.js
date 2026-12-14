// The largest ivy bed has over 230,000 vertices. Accumulate area-weighted
// normals directly in its packed order, without going through the generic
// attribute accessors for every corner of every triangle.
export function plantNormals(positions, indices) {
  const normals = new Float32Array(positions.length);
  for (let i = 0; i < indices.length; i += 3) {
    const a = 3 * indices[i], b = 3 * indices[i + 1], c = 3 * indices[i + 2];
    const ux = positions[c] - positions[b];
    const uy = positions[c + 1] - positions[b + 1];
    const uz = positions[c + 2] - positions[b + 2];
    const vx = positions[a] - positions[b];
    const vy = positions[a + 1] - positions[b + 1];
    const vz = positions[a + 2] - positions[b + 2];
    const x = uy * vz - uz * vy, y = uz * vx - ux * vz, z = ux * vy - uy * vx;
    for (let corner = i; corner < i + 3; corner++) {
      const offset = 3 * indices[corner];
      normals[offset] += x;
      normals[offset + 1] += y;
      normals[offset + 2] += z;
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const x = normals[i], y = normals[i + 1], z = normals[i + 2];
    const scale = 1 / (Math.sqrt(x * x + y * y + z * z) || 1);
    normals[i] *= scale;
    normals[i + 1] *= scale;
    normals[i + 2] *= scale;
  }
  return normals;
}

export function createGardenFlora(T) {
  const turn = Math.PI * 2;
  const color = hex => new T.Color(hex);
  function seedStream(seed) {
    return () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed / 4294967296;
    };
  }
  function surface() {
    const positions = [], colors = [], uv = [], indices = [];
    function point(x,y,z,c,u=.5,v=.5,light=1) {
      positions.push(x,y,z);
      colors.push(c.r*light,c.g*light,c.b*light);
      uv.push(u,v);
      return colors.length / 3 - 1;
    }
    function tri(a,b,c) { indices.push(a,b,c); }
    function quad(a,b,c,d) { tri(a,b,c); tri(a,c,d); }
    function finish(name) {
      const geometry=new T.BufferGeometry();
      geometry.name=name;
      geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
      geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
      geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
      geometry.setIndex(indices);
      const normals = plantNormals(geometry.attributes.position.array, geometry.index.array);
      geometry.setAttribute('normal', new T.BufferAttribute(normals, 3));
      return geometry;
    }
    return {point,tri,quad,finish};
  }

  function veinMap(palmate=false) {
    const size=256, canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d'), pixels=ctx.createImageData(size,size);
    const rand=seedStream(palmate?728:297);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++) {
      const i=(y*size+x)*4;
      const cloud=Math.sin(x*.066+1.6*Math.cos(y*.039))*Math.sin(y*.057-x*.027);
      const stipple=Math.cos(x*.17-y*.10+1.55*Math.cos(y*.097));
      const blotch=Math.max(0,cloud+.21*stipple-.18);
      const grain=rand()-.5;
      if(palmate){
        const ripple=Math.sin(x*.29+y*.24+2.6*Math.sin(x*.15-y*.16));
        const silver=Math.min(1,Math.max(0,1.15*blotch+.36*stipple+.48*ripple-.20));
        const l=205+4*cloud+4*stipple+5*ripple+18*grain;
        pixels.data.set([l-3+22*silver,l+19*silver,l-4+28*silver,255],i);
      }else{
        const l=211+12*blotch+7*stipple+grain*13;
        pixels.data.set([l-2,l,l-4,255],i);
      }
    }
    ctx.putImageData(pixels,0,0);
    ctx.scale(size,size);
    ctx.lineJoin=ctx.lineCap='round';
    function line(a,b,bend,width,opacity) {
      ctx.beginPath();
      ctx.moveTo(...a);ctx.quadraticCurveTo(...bend,...b);
      ctx.strokeStyle='rgba(255,255,234,'+opacity+')';
      ctx.lineWidth=width;ctx.stroke();
    }
    if(palmate){
      const center=[.5,.57];
      const ribs=[[-146,.69],[-104,.90],[-52,.96],[0,1.10],[52,.96],[104,.90],[146,.69]];
      const at=(angle,r)=>[center[0]+.43*r*Math.sin(angle),center[1]-.43*r*Math.cos(angle)];
      for(const [degrees,length] of ribs){
        const angle=degrees*Math.PI/180;
        for(const side of [-1,1]){
          const interval=(Math.abs(degrees)>120?36:48)*Math.PI/180;
          for(let j=1;j<=6;j++){
            const t=(j+.26*(rand()-.5))/8;
            const source=at(angle,t*length);
            const spread=side*interval*(.83-.52*t);
            const end=at(angle+spread,(t+.17+.05*rand())*length);
            const elbow=at(angle+spread*.32,(t+.14)*length);
            line(source,end,elbow,.0032,.48);
            const fork=at(angle+spread*.47,(t+.12)*length);
            line(fork,at(angle+spread*.56,(t+.23)*length),fork,.0019,.34);
            for(let k=0;k<8;k++){
              const along=.23+.75*rand(), drift=.031*(rand()-.5);
              const x=source[0]+(end[0]-source[0])*along+drift;
              const y=source[1]+(end[1]-source[1])*along+.022*(rand()-.5);
              const radius=.003+.011*rand();
              ctx.beginPath();ctx.ellipse(x,y,radius,radius*(.35+.40*rand()),angle+.7,0,turn);
              ctx.fillStyle='rgba(236,243,235,'+(.15+.30*rand())+')';ctx.fill();
            }
          }
        }
        const mid=at(angle,length*.42);
        line(center,mid,at(angle,length*.22),.008,.62);
        line(mid,at(angle,length*.98),at(angle,length*.72),.0035,.54);
      }
    } else {
      for(let j=0;j<7;j++)for(const side of [-1,1]){
        const y=.94-j*.129, jitter=.035*(rand()-.5);
        line([.50,y],[.5+side*.52,y-.16+jitter],[.5+side*.20,y-.034],.006,.67);
        for(let k=1;k<=3;k++){
          const x=.5+side*k*.11, v=y-k*.033;
          line([x,v],[x+side*.085,v-.063],[x+side*.045,v-.016],.0025,.4);
        }
      }
      line([.50,1],[.50,0],[.495,.43],.012,.7);
    }
    const texture=new T.CanvasTexture(canvas);
    texture.name=palmate?'Authored palmate venation':'Authored pinnate venation';
    texture.colorSpace=T.SRGBColorSpace;
    texture.anisotropy=4;
    return texture;
  }

  function roseMargin() {
    const size=128, canvas=document.createElement('canvas');
    canvas.width=canvas.height=size;
    const ctx=canvas.getContext('2d'),image=ctx.createImageData(size,size);
    for(let y=0;y<size;y++) for(let x=0;x<size;x++){
      const t=1-(y+.5)/size, side=(x+.5)/size*2-1;
      const tooth=(t*14+.21*Math.sign(side)+1)%1;
      const edge=.93*Math.sin(Math.PI*t)**.77*(1.13-.27*t)*(1-.065*tooth);
      const alpha=255*Math.max(0,Math.min(1,(edge-Math.abs(side))*size*.60+.5));
      image.data.set([alpha,alpha,alpha,255],(y*size+x)*4);
    }
    ctx.putImageData(image,0,0);
    const mask=new T.CanvasTexture(canvas);
    mask.name='Authored serrated rose leaflet margin';mask.anisotropy=4;
    return mask;
  }

  const stemTint=color('#73814e'), darkStem=color('#686144');
  function stalk(s,a,b,r,c) {
    const delta=new T.Vector3(b[0]-a[0],b[1]-a[1],b[2]-a[2]).normalize();
    const lateral=new T.Vector3(-delta.z,0,delta.x).normalize();
    if(lateral.lengthSq()<.5) lateral.set(1,0,0);
    const normal=new T.Vector3().crossVectors(delta,lateral);
    const rings=[a,b].map((p,j)=>Array.from({length:3},(_,k)=>{
      const u=Math.cos(k*turn/3)*r*(1-.38*j), v=Math.sin(k*turn/3)*r*(1-.38*j);
      return s.point(p[0]+lateral.x*u+normal.x*v,p[1]+normal.y*v,p[2]+lateral.z*u+normal.z*v,c);
    }));
    for(let k=0;k<3;k++)s.quad(rings[0][k],rings[0][(k+1)%3],rings[1][(k+1)%3],rings[1][k]);
  }
  function leaflet(s,root,yaw,length,width,c,{lift=.16,drop=.20,fold=.16,twist=.12,curve=.05,rows=3}={}) {
    const ca=Math.cos(yaw),sa=Math.sin(yaw);
    function vertex(t,side) {
      const envelope=Math.pow(Math.max(0,Math.sin(t*Math.PI)),.84)*(1.12-.27*t);
      const lateral=width*side*envelope+curve*length*Math.sin(t*Math.PI);
      const z=length*t;
      const rib=length*(lift*Math.sin(t*Math.PI)-drop*t*t);
      const y=rib+Math.abs(side)*fold*width*envelope+side*twist*width*t;
      const tone=.79+.23*t+.075*side;
      return s.point(root[0]+ca*lateral+sa*z,root[1]+y,root[2]-sa*lateral+ca*z,c,.5+side*.5,t,tone);
    }
    const base=vertex(0,0),tip=vertex(1,0);
    let last;
    for(let j=1;j<=rows;j++){
      const row=[-1,0,1].map(side=>vertex(j/(rows+1),side));
      if(last){s.quad(last[0],row[0],row[1],last[1]);s.quad(last[1],row[1],row[2],last[2]);}
      else {s.tri(base,row[0],row[1]);s.tri(base,row[1],row[2]);}
      last=row;
    }
    s.tri(last[0],tip,last[1]);s.tri(last[1],tip,last[2]);
  }
  function roseFrond() {
    const s=surface(), spine=z=>.14*Math.sin(Math.PI*z)-.08*z*z;
    const nodes=[0,.29,.51,.73];
    const rib=nodes.map(z=>[-1,1].map(side=>s.point(side*.009,spine(z),z,stemTint)));
    for(let i=1;i<rib.length;i++)s.quad(rib[i-1][0],rib[i][0],rib[i][1],rib[i-1][1]);
    const leaves=[
      [-1,.16,.41,.105,1.02,'#50644b'],[1,.21,.42,.113,1.06,'#5c7053'],
      [-1,.42,.52,.139,.91,'#5f744e'],[1,.48,.48,.131,.98,'#4c6449'],[0,.69,.49,.147,0,'#677f57'],
    ];
    for(const [side,z,len,w,yaw,hex] of leaves){
      const angle=side*yaw, ca=Math.cos(angle),sa=Math.sin(angle),pigment=color(hex);
      const bladeRows=[0,.51,1].map(t=>[-1,0,1].map(col=>{
        const maskSpan=.76+.24*Math.sin(t*Math.PI);
        const across=w*col*maskSpan+side*.022*Math.sin(t*Math.PI);
        const bow=.066*Math.sin(t*Math.PI)-.092*t*t;
        const y=spine(z)+bow-.030*col*col+.032*col*(t-.33);
        return s.point(ca*across+sa*len*t,y,z-sa*across+ca*len*t,pigment,
          .5+.5*col*maskSpan,t,.87+.13*t+.045*col);
      }));
      for(let j=1;j<3;j++)for(let k=1;k<3;k++){
        s.quad(bladeRows[j-1][k-1],bladeRows[j][k-1],bladeRows[j][k],bladeRows[j-1][k]);
      }
    }
    return s.finish('Rose shoot · five folded leaflets and rachis');
  }

  function squashBlade(variant) {
    const s=surface(), body=color(variant?'#657e5c':'#778e64');
    const outline=[
      [0,1.18],[9,.96],[19,.89],[28,.78],[36,.71],[44,.88],[52,1.03],[61,.88],
      [70,.85],[81,.76],[92,.67],[104,.92],[115,.82],[126,.74],[134,.66],[146,.73],
      [155,.83],[164,.72],[171,.49],[176,.26],[180,.065],
    ];
    const angles=[...outline,...outline.slice(1,-1).reverse().map(([a,r])=>[-a,r])];
    const socket=[0,.072,.11], rings=[];
    const phase=variant?1.7:.34;
    stalk(s,[0,0,0],socket,.018,stemTint);
    const center=s.point(...socket,body,.5,.43,.85);
    for(const t of [.34,.70,1]){
      const ring=angles.map(([degrees,edge],i)=>{
        const a=degrees*Math.PI/180;
        const tooth=.037*Math.sin(13*a+phase)*t;
        const flank=1+.09*Math.sin(2*a+phase)+.055*Math.sin(5*a-phase);
        const radius=(edge*flank+tooth)*t;
        const u=Math.sin(a)*radius,v=Math.cos(a)*radius;
        const twist=.08*Math.sin(2*a+phase)*t;
        const sweep=(variant?.13:-.09)*v*v;
        const x=u*(variant?1.08:.96)+sweep+twist*v;
        const z=v*(variant?.95:1.04)-twist*u;
        const rib=Math.max(...[0,52,104,146].map(d=>Math.exp(-((Math.abs(degrees)-d)**2)/73)));
        const flute=(.093*Math.sin(Math.PI*t)+.032*t)*(1-rib);
        const droop=(variant?.35:-.11)*u*u+(variant?.32:.44)*Math.max(0,v)**2;
        const curl=t**3*(.12*Math.sin(3*a+phase)+.07*Math.cos(8*a-phase));
        const y=.04*Math.sin(t*Math.PI)-droop+flute+curl+(variant?.17:-.23)*u*t+.22*u*v;
        const tone=.88+.09*rib+.053*Math.sin(3*a+phase)+.048*Math.cos(1.7*a+t*5)+.020*(i%2)*t;
        return s.point(socket[0]+x,socket[1]+y,socket[2]+z,body,.5+.43*u,.43+.43*v,tone);
      });
      rings.push(ring);
    }
    for(let i=0;i<angles.length;i++){
      const j=(i+1)%angles.length;
      s.tri(center,rings[0][i],rings[0][j]);
      for(let k=1;k<rings.length;k++)s.quad(rings[k-1][i],rings[k][i],rings[k][j],rings[k-1][j]);
    }
    return s.finish('Squash · cupped palmate blade on petiole '+variant);
  }
  function dryLeaf(variant,neutral=false) {
    const s=surface();
    const palette=['#b89575','#c4a27c','#ac7650','#c2ac88','#c5a17c','#98765b','#b99471','#a98b69'];
    const c=color(neutral?(variant?'#bdaf91':'#c3af8c'):palette[variant]);
    const length=[1.54,1.38,1.32,1.51][variant%4], w=[.45,.53,.42,.67][variant%4];
    stalk(s,[.05,.08,-.89],[0,.05,-.65],.016,neutral?color('#a39576'):darkStem);
    const lobed=variant%4===3, n=lobed?8:5;
    let last;
    const bottom=s.point(0,.05,-.65,c,.5,0,.70);
    for(let j=1;j<n;j++){
      const t=j/n, width=w*Math.sin(Math.PI*t)**.86*(lobed && j%2===0?.73:1);
      const offset=.13*Math.sin(Math.PI*t+variant*.58)*t, z=-.65+length*t;
      const spine=.04+(.17+.02*variant)*t*t+.05*Math.sin(t*Math.PI);
      const row=[-1,0,1].map(side=>{
        const curl=side===0?0:width*(.23+.32*Math.sin((3*t+variant*.43+side)*2))+.067*(1+.25*variant)*t;
        return s.point(offset+side*width,spine+curl,z+.047*side*Math.sin(j+variant),c,.5+side*.5,t,.82+.12*side+.14*Math.sin(t*5+variant));
      });
      if(last){s.quad(last[0],row[0],row[1],last[1]);s.quad(last[1],row[1],row[2],last[2]);}
      else {s.tri(bottom,row[0],row[1]);s.tri(bottom,row[1],row[2]);}
      last=row;
    }
    const tip=s.point(.10*Math.sin(variant+1),.18+.043*variant,length-.65,c,.5,1,.91);
    s.tri(last[0],tip,last[1]);s.tri(last[1],tip,last[2]);
    return s.finish('Dry curled leaf '+variant);
  }
  function sprig(variant,singleTwig=false){
    const s=surface(),rand=seedStream(312+variant*71+(singleTwig?83:0));
    const branches=singleTwig?1:3;
    const palette=singleTwig?['#6b8155','#708851','#859265','#68805a']:['#839858','#8fa76a','#7f995a','#9ba96b'];
    for(let i=0;i<branches;i++){
      const yaw=singleTwig?0:i*turn/branches+.27+rand()*.63,ca=Math.cos(yaw),sa=Math.sin(yaw);
      const len=.68+rand()*.22, h=.21+rand()*.30;
      const at=t=>[sa*t*len,-.04+h*Math.sin(t*1.72),ca*t*len];
      stalk(s,at(0),at(.91),.015,stemTint);
      const count=singleTwig?8:3;
      for(let j=0;j<count;j++){
        const side=j%2?1:-1, t=.10+j*.78/(count-1);
        const length=(singleTwig?.30:.46)+rand()*.16;
        const width=length*(variant===2 && singleTwig?.24:.32);
        leaflet(s,at(t),yaw+(j===count-1?.09:side*(.83+rand()*.45)),length,width,color(palette[(j+i)%4]),
          {rows:singleTwig?3:1,lift:.30,drop:.05+rand()*.25,fold:-.37,twist:side*.43,curve:side*.05});
      }
    }
    return s.finish((singleTwig?'Raster source twig ':'Planter shoot ')+variant);
  }
  function thicketTemplates() {
    const tile=128, canvas=document.createElement('canvas');
    canvas.width=tile*3;canvas.height=tile;
    const ctx=canvas.getContext('2d'), pigment=new T.Color(),light=new T.Vector3(-.25,.84,.48).normalize();
    const extent=.63, zMin=-.09, depth=1.46;
    for(let k=0;k<3;k++){
      const g=sprig(k,true),{position,color:col,normal}=g.attributes,ids=g.index.array;
      const faces=[];
      for(let i=0;i<ids.length;i+=3)faces.push([ids[i],ids[i+1],ids[i+2]]);
      const height=f=>position.getY(f[0])+position.getY(f[1])+position.getY(f[2]);
      faces.sort((a,b)=>height(a)-height(b));
      for(const face of faces){
        const shade=face.reduce((sum,id)=>sum+Math.max(0,normal.getX(id)*light.x+normal.getY(id)*light.y+normal.getZ(id)*light.z),0)/3;
        pigment.setRGB(...['getX','getY','getZ'].map(key=>face.reduce((sum,id)=>sum+col[key](id),0)/3));
        ctx.fillStyle=pigment.multiplyScalar(.77+.27*shade).getStyle();
        ctx.beginPath();
        face.forEach((id,j)=>{
          const u=.5+position.getX(id)/(2*extent),v=1-(position.getZ(id)-zMin)/depth;
          ctx[j===0?'moveTo':'lineTo']((k+u)*tile,v*tile);
        });
        ctx.closePath();ctx.fill();
      }
      g.dispose();
    }
    const map=new T.CanvasTexture(canvas);
    map.name='Authored twig silhouettes';map.colorSpace=T.SRGBColorSpace;map.anisotropy=4;
    const white=color('#ffffff');
    const forms=Array.from({length:3},(_,k)=>{
      const s=surface();
      for(let j=0;j<3;j++){
        const a=j*turn/3+.31*k,sa=Math.sin(a),ca=Math.cos(a);
        const rows=[0,.51,1].map(t=>[-1,0,1].map(side=>{
          const x=extent*side,z=zMin+depth*t;
          const y=.38*Math.sin(t*1.8)-.05-.14*side*side+.13*Math.sin(j*2.7+k)*side*z;
          return s.point(x*ca+z*sa,y,z*ca-x*sa,white,(j+.006+(.5+.5*side)*.988)/3,.006+t*.988);
        }));
        for(let h=1;h<3;h++)for(let v=1;v<3;v++)s.quad(rows[h-1][v-1],rows[h][v-1],rows[h][v],rows[h-1][v]);
      }
      return s.finish('Three folded understory shoots '+k);
    });
    return {map,forms};
  }

  function woodlandSprays() {
    const tile=256, canvas=document.createElement('canvas');
    canvas.width=canvas.height=tile*2;
    const ctx=canvas.getContext('2d');
    const pictures=['#6c7d45','#808e52','#637b50','#89985b'];
    pictures.forEach((shade,variant)=>{
      const rand=seedStream(43113+variant*2389), pigment=color(shade);
      ctx.save();
      ctx.translate((variant%2)*tile,Math.floor(variant/2)*tile);
      ctx.scale(tile,tile);
      const start=[.49,.95];
      const end=[.45+(rand()-.5)*.24,.105+rand()*.07];
      const at=t=>[start[0]+(end[0]-start[0])*t+.071*Math.sin(t*3.1),start[1]+(end[1]-start[1])*t];
      function twig(a,b,width) {
        ctx.beginPath();ctx.moveTo(...a);ctx.lineTo(...b);
        ctx.strokeStyle='#645341';ctx.lineWidth=width;ctx.stroke();
      }
      function oval(x,y,angle,length,width,light) {
        ctx.save();ctx.translate(x,y);ctx.rotate(angle);
        const curve=.11+.14*rand();
        ctx.beginPath();ctx.moveTo(0,-length*.52);
        ctx.bezierCurveTo(width*.64,-length*.30,width*.65,length*.24,0,length*.48);
        ctx.bezierCurveTo(-width*.73,length*.17,-width*.30,-length*.40,0,-length*.52);
        const fill=ctx.createLinearGradient(-width*.45,-length*.4,width*.40,length*.32);
        fill.addColorStop(0,pigment.clone().multiplyScalar(light*1.21).getStyle());
        fill.addColorStop(.55,pigment.clone().multiplyScalar(light).getStyle());
        fill.addColorStop(1,pigment.clone().multiplyScalar(light*.68).getStyle());
        ctx.fillStyle=fill;ctx.fill();
        ctx.beginPath();ctx.moveTo(0,-length*.42);
        ctx.quadraticCurveTo(width*curve,0,0,length*.33);
        ctx.strokeStyle='rgba(182,185,121,.32)';ctx.lineWidth=.0021;ctx.stroke();
        ctx.restore();
      }
      for(let j=0;j<14;j++) twig(at(j/14),at((j+1)/14),.010-j*.00045);
      for(let i=0;i<11;i++) {
        const t=.14+i*.073, root=at(t);
        const side=i%2?1:-1;
        const reach=(.18+.13*rand())*Math.sin(t*2.85);
        const tip=[root[0]+side*reach,root[1]-.12-.11*rand()];
        twig(root,tip,.0047);
        for(let j=0;j<9;j++) {
          const along=.13+j*.096, alternate=j%2?1:-1;
          const x=root[0]+(tip[0]-root[0])*along+(rand()-.5)*.062;
          const y=root[1]+(tip[1]-root[1])*along+alternate*(.026+.023*rand());
          const length=(.068+.050*rand())*(1-.29*along);
          oval(x,y,side*(.57+rand()*1.14)+alternate*.50,length,length*(.40+.25*rand()),.66+.78*rand());
        }
      }
      for(let j=0;j<7;j++) {
        const p=at(.43+j*.078),length=.056+.043*rand();
        oval(p[0]+(rand()-.5)*.06,p[1],(rand()-.5)*1.8,length,length*.57,.82+.42*rand());
      }
      ctx.restore();
    });
    const white=color('#ffffff'), spray=surface();
    for(let i=0;i<3;i++) {
      const angle=i*turn/3,dx=Math.sin(angle),dz=Math.cos(angle);
      const rows=[0,.52,1].map(t=>[-1,0,1].map(side=>{
        const x=.66*side, depth=.50*t+.15*Math.sin(t*3)-.14*side*side;
        return spray.point(x*dz+depth*dx,(t-.28)*.98,x*dx-depth*dz,white,.012+(.5+.5*side)*.976,.012+.976*t);
      }));
      for(let y=1;y<3;y++) for(let x=1;x<3;x++) spray.quad(rows[y-1][x-1],rows[y][x-1],rows[y][x],rows[y-1][x]);
    }
    const map=new T.CanvasTexture(canvas);
    map.name='Procedural woodland leaves';
    map.colorSpace=T.SRGBColorSpace;
    map.anisotropy=4;
    return {map,spray:spray.finish('Woodland spray')};
  }

  function roseHead(s,origin,scale,phase,pink,compact,neutral,rand,lean=0,roll=0) {
    const body=color(neutral?'#fff5ee':pink?'#e8a1b9':'#fff2eb');
    const heart=color(neutral?'#d5a899':pink?'#c88098':'#e4b7aa');
    const lip=color(neutral?'#fff9f3':pink?'#ffdee6':'#fff9f3');
    const leaves=color(neutral?'#b9aa89':'#739058');
    const [ox,oy,oz]=origin;
    const cosX=Math.cos(lean),sinX=Math.sin(lean),cosZ=Math.cos(roll),sinZ=Math.sin(roll);
    function pt(x,y,z,col,amount=1){
      const h=y*cosX-z*sinX;
      return s.point(ox+(x*cosZ-h*sinZ)*scale,oy+(x*sinZ+h*cosZ)*scale,oz+(y*sinX+z*cosX)*scale,col,.5,.5,amount);
    }
    const base=pt(0,-.27,0,leaves);
    for(let i=0;i<5;i++){
      const a=i*turn/5+phase;
      const sepal=(radius,angle,y)=>pt(Math.sin(angle)*radius,y,Math.cos(angle)*radius,leaves);
      const l=sepal(.24,a-.44,-.16),r=sepal(.24,a+.44,-.16),t=sepal(.74,a,-.24);
      s.tri(base,r,l);s.tri(l,r,t);
    }
    const bottom=pt(0,-.49,0,heart,.82),topPlug=pt(.028,.39,.015,heart,.89);
    const cup=Array.from({length:8},(_,i)=>{
      const a=i*turn/8+phase, r=.69+.034*Math.cos(a*3);
      return pt(Math.sin(a)*r,-.105+.052*Math.sin(2*a),Math.cos(a)*r,body,.79);
    });
    for(let i=0;i<cup.length;i++){
      const n=(i+1)%cup.length;
      s.tri(bottom,cup[n],cup[i]);s.tri(topPlug,cup[i],cup[n]);
    }
    const whorls=neutral?[[5,.92,.23],[4,.61,.40],[3,.27,.54]]:compact?[[5,.90,.32],[4,.54,.49],[3,.23,.60]]:
      [[6,.96,.23],[5,.73,.37],[4,.48,.49],[3,.22,.59]];
    for(const [k,[count,radius,height]] of whorls.entries()){
      for(let i=0;i<count;i++){
        const a=phase+i*turn/count+k*2.39996+.12*(rand()-.5);
        const r=radius*(neutral?.91+rand()*.14:.82+rand()*.30), top=height+(rand()-.5)*(neutral?.13:.25);
        const pad=compact?.90:1;
        const shade=.91+rand()*.12;
        const spreading=turn/count*.88*pad, ca=Math.cos(a),sa=Math.sin(a);
        const bed=body.clone().lerp(heart,.45+.09*k);
        const mid=body.clone().lerp(heart,.14+.024*k);
        const outer=lip.clone().lerp(body,.22+.10*k);
        const heel=pt(sa*r*.29,-.25+.103*k,ca*r*.29,bed,shade*.82);
        const shoulder=u=>{
          const theta=a+spreading*u*.71-.08;
          const arm=r*(.72-.30*u*u);
          return pt(Math.sin(theta)*arm,-.004+.082*k+.057*u,Math.cos(theta)*arm,mid,shade);
        };
        const left=shoulder(-1),center=shoulder(0),right=shoulder(1);
        s.tri(heel,left,center);s.tri(heel,center,right);
        const rim=[];
        const points=neutral?5:compact?4:6;
        for(let j=0;j<points;j++){
          const u=2*j/(points-1)-1;
          const arc=Math.sqrt(Math.max(0,1-u*u));
          const theta=a+spreading*u+.16+.036*Math.sin(a+u*5);
          const reach=r*(.38+.62*arc+.025*Math.sin(u*7+a)*arc);
          const y=top*(.12+.88*arc)-.040*u*u+.035*Math.cos(u*5+a)*arc+.041*u;
          rim.push(pt(Math.sin(theta)*reach,y,Math.cos(theta)*reach,outer,shade*(1+.055*u)));
        }
        s.tri(left,rim[0],rim[1]);s.tri(left,rim[1],center);
        for(let j=1;j<points-2;j++)s.tri(center,rim[j],rim[j+1]);
        s.tri(center,rim[points-2],right);s.tri(right,rim[points-2],rim[points-1]);
      }
    }
  }
  function flower(variant,terrace){
    const s=surface(),rand=seedStream(981+variant*71+(terrace?19:0)),pink=variant<2;
    if(terrace&&variant%2===1){
      for(const [x,y,z,scale,lean,roll] of [[-.42,.09,-.13,.31,-.42,.51],[.39,-.08,-.09,.32,.96,-.42],
        [.02,.22,.35,.34,.51,.12],[-.30,-.24,.39,.25,1.23,.60],
        [.02,.17,-.41,.29,-.65,-.42]]){
        stalk(s,[0,-.20,0],[x,y,z],.045,stemTint);
        roseHead(s,[x,y,z],scale,rand()*turn,pink,true,false,rand,lean,roll);
      }
    }else roseHead(s,[0,0,0],terrace?.93:1.04,rand()*turn,pink,!terrace,!terrace,rand);
    return s.finish((terrace?'Terrace rose ':'Shrub rose ')+variant);
  }
  const thicket=thicketTemplates();
  const woodland=woodlandSprays();
  const sequence=(n,build)=>Array.from({length:n},(_,i)=>build(i));
  return {
    pinnateMap:veinMap(),palmateMap:veinMap(true),roseMask:roseMargin(),
    roseSpray:roseFrond(),squashBlades:sequence(2,squashBlade),
    gardenBlooms:sequence(4,i=>flower(i,true)),corollaFaces:sequence(4,i=>flower(i,false)),
    botanicalForms:[dryLeaf(0,true),dryLeaf(1,true),sprig(2),sprig(3)],
    twigMap:thicket.map,thickets:thicket.forms,curls:sequence(8,dryLeaf),
    woodlandMap:woodland.map,woodlandSpray:woodland.spray,
  };
}
