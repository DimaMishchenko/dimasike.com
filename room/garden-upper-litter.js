export function createUpperDuff(T,rand,anisotropy) {
  const {PI}=Math;
  const duffCanvas=document.createElement('canvas');
  duffCanvas.width=duffCanvas.height=512;
  const brush=duffCanvas.getContext('2d'), draw=rand(835219);
  brush.fillStyle='#594534';brush.fillRect(0,0,512,512);
  const pulp=['#554637','#604633','#5d4935','#584231','#6e523b','#6c5942','#766249','#816248','#867053','#967859','#55523b','#444633'];
  function pigment(){return pulp[Math.floor(draw()*pulp.length)];}
  for(let i=0;i<20000;i++){
    brush.fillStyle=pigment();
    brush.fillRect(draw()*512,draw()*512,1+draw()*5,1+draw()*3);
  }
  for(let i=0;i<1450;i++){
    const x=draw()*512,y=draw()*512,angle=draw()*PI*2;
    const length=3+draw()**1.5*19,width=length*(.14+.26*draw()),bend=(draw()-.5)*width;
    const left=pigment(),right=pigment(),lobed=draw()>.65;
    for(const ox of [0,x<26?512:-512]) for(const oy of [0,y<26?512:-512]){
      if(ox && x>=26 && x<486 || oy && y>=26 && y<486)continue;
      brush.save();brush.translate(x+ox,y+oy);brush.rotate(angle);
      for(const wing of [-1,1]){
        brush.beginPath();brush.moveTo(-length*.47,0);
        brush.lineTo(-length*.24,bend+wing*width*.83);
        brush.lineTo(-length*.07,bend+wing*width*(lobed?.55:1));
        brush.lineTo(length*.08,bend+wing*width*(lobed?1.13:.92));
        brush.lineTo(length*.34,bend+wing*width*.39);
        brush.lineTo(length*.55,0);brush.lineTo(0,bend*.58);brush.closePath();
        brush.fillStyle=wing===1?left:right;brush.fill();
      }
      brush.restore();
    }
  }
  const duffTexture=new T.CanvasTexture(duffCanvas);
  duffTexture.wrapS=duffTexture.wrapT=T.RepeatWrapping;
  duffTexture.colorSpace=T.SRGBColorSpace;
  duffTexture.anisotropy=anisotropy;
  return duffTexture;
}

export async function addUpperLitter({
  T, scene, rand, leafMap, floorMap, instance, terrain, groundMaterial, drapeToe, ivyEdgeOpening, stoneCap, wallEdge, stoneFront, stoneTop,
  onStair, inLawnBed, slats, yieldBuild,
}) {
  const {sin,cos,abs,sqrt,PI} = Math;
  const wind = rand(194687);
  const patches = [];
  function pocket(x,z,rx,rz,h) {
    const meadow=T.MathUtils.smoothstep(x,13.55,16.57);
    patches.push({x,z,rx:rx*(1-.23*meadow),rz:rz*(1-.26*meadow),h:h*(.88-.43*meadow),
      angle:(wind()-.5)*.51,phase:wind()*PI*2,meadow});
  }
  for(let x=8.92;x<16.96;x+=.41+wind()*.69) {
    const crest=stoneFront(x);
    pocket(x,crest-.22-wind()*.38,.36+wind()*.48,.18+wind()*.25,.043+wind()*.066);
    if(wind()<.78) pocket(x+.27,wallEdge(x)+.09,.22+wind()*.30,.084+wind()*.12,.027+wind()*.055);
    pocket(x-.23,crest-.95-wind()*.81,.38+wind()*.61,.21+wind()*.52,.034+wind()*.080);
  }
  pocket(15.96,7.77,.35,.27,.078);
  pocket(16.56,7.59,.48,.27,.084);
  pocket(16.15,7.04,.45,.36,.078);
  function shape(p,x,z) {
    const dx=x-p.x,dz=z-p.z,c=cos(p.angle),s=sin(p.angle);
    const u=(dx*c+dz*s)/p.rx,v=(dz*c-dx*s)/p.rz;
    const dist=sqrt(u*u+v*v);
    if(dist>1.3) return 0;
    const a=Math.atan2(v,u);
    const edge=1+.13*sin(3*a+p.phase)+.09*cos(5*a-p.phase);
    const profile=Math.max(0,1-(dist/edge)**2);
    return p.h*profile*profile*(.83+.18*sin(2.5*u+p.phase)*cos(3*v-p.phase));
  }
  const vertices=terrain.attributes.position;
  const stride=terrain.parameters.widthSegments+1;
  const originX=vertices.getX(0),originZ=vertices.getZ(0);
  const xStep=vertices.getX(1)-originX,zStep=vertices.getZ(stride)-originZ;
  function ground(x,z) {
    const gx=(x-originX)/xStep,gz=(z-originZ)/zStep;
    const cellX=Math.floor(gx),cellZ=Math.floor(gz),corner=cellZ*stride+cellX;
    const u=gx-cellX,v=gz-cellZ,h10=vertices.getY(corner+1),h01=vertices.getY(corner+stride);
    if(u+v<=1) return (1-u-v)*vertices.getY(corner)+u*h10+v*h01;
    return (u+v-1)*vertices.getY(corner+stride+1)+(1-u)*h01+(1-v)*h10;
  }
  function buildup(x,z) {
    let h=0;
    for(const p of patches) {
      if(abs(x-p.x)<p.rx*1.35 && abs(z-p.z)<p.rz*1.7) h=Math.max(h,shape(p,x,z));
    }
    return h;
  }
  const ridgePositions=[],ridgeUV=[],ridgeColors=[],ridgeIndices=[];
  for(const p of patches) {
    const first=ridgePositions.length/3, segments=17, rings=5;
    for(let n=0;n<=rings;n++) for(let i=0;i<segments;i++) {
      const t=n/rings, a=i*PI*2/segments, edge=1+.13*sin(3*a+p.phase)+.09*cos(5*a-p.phase);
      const u=p.rx*(t||.006)*edge*cos(a),v=p.rz*(t||.006)*edge*sin(a);
      const x=p.x+u*cos(p.angle)-v*sin(p.angle),z=p.z+u*sin(p.angle)+v*cos(p.angle);
      const height=ground(x,z)+shape(p,x,z)-.014-.004*t;
      ridgePositions.push(x,height,z);
      ridgeUV.push(x*.59,z*.59);
      const shade=.78+.15*t+.067*cos(a*3+p.phase)+.25*p.meadow;
      ridgeColors.push(shade,shade*(.96+.07*p.meadow),shade*.91);
      if(n>0) {
        const j=first+(n-1)*segments+i,k=first+(n-1)*segments+(i+1)%segments;
        ridgeIndices.push(j,k,k+segments,j,k+segments,j+segments);
      }
    }
  }
  const apronStart=ridgePositions.length/3, stations=42, slices=12;
  for(let i=0;i<=stations;i++) {
    const x=16.09+(17.145-16.09)*i/stations, face=stoneFront(x);
    const end=T.MathUtils.smoothstep(x,16.09,16.53)*(1-T.MathUtils.smoothstep(x,17.09,17.145));
    const lip=.014+.013*sin(x*17.3)+.008*cos(x*36.2);
    for(let j=0;j<=slices;j++) {
      const t=j/slices, z=face+lip-.038+t*.31, soil=ground(x,z);
      const rim=T.MathUtils.smoothstep(t,0,.16)*(1-T.MathUtils.smoothstep(t,.23,1));
      const height=soil-.006+end*rim*Math.max(0,stoneCap(x)-.025+.012*sin(13.9*x)-soil);
      ridgePositions.push(x,height,z);
      ridgeUV.push(x*.5,z*.5);
      ridgeColors.push(1,1,1);
      if(i && j) {
        const k=apronStart+i*(slices+1)+j;
        ridgeIndices.push(k-slices-2,k-slices-1,k,k-slices-2,k,k-1);
      }
    }
  }
  const slopeIndices=ridgeIndices.length;
  const trapped=[];
  for(let x=10.72;x<16.86;x+=.29+wind()*.56) {
    const extent=.27+wind()*.61,depth=.044+wind()*.083;
    trapped.push({x,extent,depth,phase:wind()*PI*2});
  }
  function crestHeight(x,z) {
    const shoulder=z-stoneFront(x);
    const back=T.MathUtils.smoothstep(shoulder,.083,.187);
    const apron=T.MathUtils.smoothstep(shoulder,-.071,.007);
    return Math.max(ground(x,z),stoneTop(x)-.006-.076*(1-apron)-.061*back);
  }
  for(const pocket of trapped) {
    const {x:cx,extent,depth,phase}=pocket,first=ridgePositions.length/3,rows=10,cols=6;
    for(let i=0;i<=rows;i++) for(let j=0;j<=cols;j++) {
      const t=i/rows,side=j/cols,envelope=Math.sin(t*PI)**.56;
      const x=cx+(t-.5)*extent+.020*Math.sin(side*5+phase)*envelope;
      const shoulder=.071+.020*Math.sin(5.3*t+phase)+(side-.5)*depth*2.35*envelope*(1+.22*Math.sin(5*t+phase));
      const z=stoneFront(x)+shoulder;
      const rise=envelope*(.015+.044*Math.sin(side*PI)**1.25)*(.8+.24*Math.cos(t*7+phase));
      const y=crestHeight(x,z)+rise-.014;
      ridgePositions.push(x,y,z);
      ridgeUV.push(x*.59,z*.59);
      const shade=.81+.068*Math.sin(t*5+side*7+phase);
      ridgeColors.push(shade,shade*.91,shade*.83);
      if(i>0&&j>0){
        const k=first+i*(cols+1)+j;
        ridgeIndices.push(k-cols-2,k-cols-1,k,k-cols-2,k,k-1);
      }
    }
  }
  const ridge=new T.BufferGeometry();
  ridge.setAttribute('position',new T.Float32BufferAttribute(ridgePositions,3));
  ridge.setAttribute('uv',new T.Float32BufferAttribute(ridgeUV,2));
  ridge.setAttribute('color',new T.Float32BufferAttribute(ridgeColors,3));
  ridge.setIndex(ridgeIndices);
  ridge.computeVertexNormals();
  const ivyDistance=new Float32Array(ridgePositions.length/3);
  const bankOpening=new Float32Array(ivyDistance.length);
  for(let i=0;i<ivyDistance.length;i++) {
    if ((i & 255) === 0) await yieldBuild();
    const x=ridgePositions[3*i],depth=ridgePositions[3*i+2]-drapeToe(x);
    ivyDistance[i]=depth;
    bankOpening[i]=ivyEdgeOpening(x,depth);
  }
  ridge.setAttribute('ivyDistance',new T.Float32BufferAttribute(ivyDistance,1));
  ridge.setAttribute('bankOpening',new T.Float32BufferAttribute(bankOpening,1));
  ridge.addGroup(0,slopeIndices,0);
  ridge.addGroup(slopeIndices,ridgeIndices.length-slopeIndices,1);
  const lipMaterial=new T.MeshStandardMaterial({map:floorMap,vertexColors:true,roughness:.99});
  const leafMould=new T.Mesh(ridge,[groundMaterial,lipMaterial]);
  lipMaterial.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 litterPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n litterPoint=position;');
    shader.fragmentShader='varying vec3 litterPoint;\n'+shader.fragmentShader
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float margin=smoothstep(14.45,16.8,litterPoint.x)*(1.0-smoothstep(7.68,8.36,litterPoint.z));
        reflectedLight.indirectDiffuse*=1.0+.28*margin;`);
  };
  leafMould.receiveShadow=true;
  scene.add(leafMould);

  function leafBlade(widths,twist,camber) {
    const positions=[], colors=[], uv=[], indices=[];
    function point(x,y,z,u,v,shade) {
      positions.push(x,y,z);uv.push(u,v);colors.push(shade,shade*.98,shade*.95);
      return positions.length/3-1;
    }
    const root=point(0,.01,-.53,.5,0,.62);
    let last;
    for(let j=0;j<widths.length;j++) {
      const t=(j+1)/(widths.length+1), rib=camber*(.45*t+t*t)+.06*sin(t*PI);
      const row=[-1,0,1].map(side=>{
        const w=widths[j]*(1+.17*sin(j*2.7+side));
        return point(.085*sin(t*PI)*twist+side*w,rib+abs(side)*w*(.35+.47*sin(4*t+side*twist)),
          t-.53+.057*side*cos(j*2.2+twist),.5+side*.49,t,.76+.12*side+.12*sin(t*3+side));
      });
      if(last) indices.push(last[0],row[0],last[1],last[1],row[0],row[1],last[1],row[1],last[2],last[2],row[1],row[2]);
      else indices.push(root,row[0],row[1],root,row[1],row[2]);
      last=row;
    }
    const tip=point(twist*.13,camber*1.52,.55,.5,1,.78);
    indices.push(last[0],tip,last[1],last[1],tip,last[2]);
    const stem=point(-twist*.04,.025,-.76,.49,0,.67), side=point(.018,.014,-.48,.53,.01,.68);
    indices.push(stem,root,side);
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    geometry.setIndex(indices);geometry.computeVertexNormals();
    return geometry;
  }
  const blades=[
    leafBlade([.12,.25,.27,.18,.11],.71,.12),
    leafBlade([.09,.24,.14,.32,.16,.22,.07],-.85,.21),
    leafBlade([.08,.16,.19,.15,.07],.6,.36),
    leafBlade([.18,.37,.31,.16],-.42,.08),
  ];
  const finish=new T.MeshStandardMaterial({color:'#c7b39b',map:leafMap,side:T.DoubleSide,roughness:.97,vertexColors:true,envMapIntensity:.30});
  const tones=['#ae754c','#996743','#70472f','#a88153','#b87e55','#86654c','#9e5e45','#bba286','#795739','#7f6d4b','#93573d','#b68158'];
  const exposedTones=['#c49565','#cda073','#ab7c57','#c29a68','#ccaf83','#a28763','#bf9069','#d5b78c','#9c6945','#b0a076','#b17d61','#c3a086'];
  const exposedColor=new T.Color();
  const color=new T.Color(),up=new T.Vector3(),along=new T.Vector3(),across=new T.Vector3(),matrix=new T.Matrix4(),tiltMatrix=new T.Matrix4(),rotation=new T.Object3D().rotation;
  const litterSurface=(x,z)=>ground(x,z)+Math.max(0,buildup(x,z)-.014);
  function place(geometry,x,z,length,heading,tilt,roll,group,tone,buried=0,height=litterSurface) {
    const sample=.026;
    const dx=(height(x+sample,z)-height(x-sample,z))/(2*sample);
    const dz=(height(x,z+sample)-height(x,z-sample))/(2*sample);
    up.set(-dx,1,-dz).normalize();
    along.set(sin(heading),0,cos(heading));
    along.addScaledVector(up,-along.dot(up)).normalize();
    across.crossVectors(up,along);
    matrix.makeBasis(across,up,along);
    matrix.multiply(tiltMatrix.makeRotationFromEuler(rotation.set(tilt,0,roll)));
    rotation.setFromRotationMatrix(matrix);
    instance(geometry,finish,x,height(x,z)+.007+length*buried,z,length,length,length,
      rotation.x,rotation.y,rotation.z,tone,group);
  }
  function fallen(x,z,index) {
    if(onStair(x,z,.079)||inLawnBed(x,z,.085))return;
    if(abs(z-wallEdge(x)-.33)<.21&&x<15.46)return;
    const seam=z-stoneFront(x);
    if(x>10.9 && x<16.8 && seam>-.084 && seam<.148)return;
    if(Math.hypot((x-15)/.31,(z-7.86)/.27)<1 || Math.hypot((x-16.23)/.33,(z-7.81)/.33)<1)return;
    const pile=buildup(x,z), length=.031+wind()**1.28*.065;
    const tone=Math.floor(wind()*tones.length);
    const exposure=T.MathUtils.smoothstep(x,13.82,16.68)*(1-T.MathUtils.smoothstep(z,7.61,8.22));
    const decay=exposure*T.MathUtils.smoothstep(z,6.42,7.23);
    const tint=color.set(tones[tone]).lerp(exposedColor.set(exposedTones[tone]),exposure*(1-.66*decay))
      .multiplyScalar((.76+.54*wind())*(1-.20*decay));
    place(blades[index%4],x,z,length,wind()*2*PI,(wind()-.5)*(.39+pile*4),(wind()-.5)*1.31,'slopeLeaves',tint,.017+wind()*.085);
  }
  for(let i=0;i<960;i++) {
    if ((i & 127) === 0) await yieldBuild();
    const x=8.62+wind()*8.44,z=5.21+wind()*2.94;
    fallen(x,z,i);
  }
  for(const p of patches) {
    const count=Math.floor(23+p.rx*p.rz*112);
    for(let i=0;i<count;i++) {
      const a=wind()*PI*2,d=Math.min(1.3,sqrt(wind())*(.87+.34*wind()));
      const u=p.rx*d*cos(a),v=p.rz*d*sin(a);
      fallen(p.x+u*cos(p.angle)-v*sin(p.angle),p.z+u*sin(p.angle)+v*cos(p.angle),i);
    }
  }
  const driftWind=rand(972143);
  for(let patch=0;patch<93;patch++) {
    if ((patch & 15) === 0) await yieldBuild();
    const cx=11.42+(patch+driftWind())/93*5.61;
    const layer=patch%5;
    const seam=stoneFront(cx);
    const cz=layer===4?seam+.10+.63*driftWind():seam-.25-(.78+.49*layer)*driftWind();
    const span=.11+.29*driftWind(), depth=.10+.16*driftWind(), angle=(driftWind()-.6)*.78;
    for(let i=0;i<14;i++) {
      const direction=driftWind()*PI*2,spread=sqrt(driftWind());
      const u=span*spread*cos(direction),v=depth*spread*sin(direction);
      const x=cx+u*cos(angle)-v*sin(angle),z=cz+u*sin(angle)+v*cos(angle);
      const along=z-stoneFront(x);
      if(onStair(x,z,.09)||inLawnBed(x,z,.09)||abs(along)<.11||(x<15.46&&abs(z-wallEdge(x)-.34)<.24)
        ||Math.hypot((x-15)/.33,(z-7.86)/.28)<1||Math.hypot((x-16.23)/.33,(z-7.81)/.33)<1) continue;
      if(z>8.34||z<4.41||x>17.15) continue;
      const length=.028+driftWind()**1.46*.087;
      const hue=Math.floor(driftWind()*tones.length);
      const decay=T.MathUtils.smoothstep(x,13.07,15.10)*T.MathUtils.smoothstep(z,6.44,7.24);
      const tint=color.set(tones[hue]).lerp(exposedColor.set(exposedTones[hue]),(.39+.61*driftWind())*(1-.53*decay))
        .multiplyScalar((.77+.47*driftWind())*(1-.18*decay));
      place(blades[i%2],x,z,length,driftWind()*PI*2,(driftWind()-.5)*.6,
        (driftWind()-.5)*.83,'slopeDrifts',tint);
    }
  }
  function looseBit(x,z,index,height,group) {
    const size=.034+.066*wind()**1.22;
    const shade=color.set(tones[Math.floor(wind()*tones.length)]).multiplyScalar(.69+.55*wind());
    place(blades[index%4],x,z,size,wind()*2*PI,(wind()-.5)*.81,(wind()-.5)*1.13,group,shade,.056,height);
  }
  for(const {x:cx,extent,depth,phase} of trapped) {
    const tally=Math.ceil(27+extent*49);
    for(let i=0;i<tally;i++) {
      const t=wind(),x=cx+(t-.5)*extent*1.14, envelope=Math.sin(PI*t)**.54;
      const shoulder=.065+.018*Math.sin(5.3*t+phase)+(wind()-.5)*2.65*depth*envelope;
      const z=stoneFront(x)+shoulder;
      looseBit(x,z,i,(xx,zz)=>crestHeight(xx,zz)+.008+envelope*.024,'slopeLeaves');
    }
  }
  for(const slat of slats) {
    const {x,y,z,width,dx,dz}=slat;
    const mound=.55+.45*Math.sin(x*3.67+.94*Math.sin(x*2.1));
    for(let i=0;i<Math.floor(1+15*mound*mound);i++) {
      const px=x+(wind()-.5)*width,pz=z+(wind()-.5)*.324;
      if(Math.hypot((px-15)/.30,(pz-7.86)/.27)<1)continue;
      looseBit(px,pz,i,(xx,zz)=>Math.max(ground(xx,zz),y+.0195+dx*(xx-x)+dz*(zz-z))+.003*Math.cos(i),'upperLitter');
    }
  }
  const stems=[],colors=[],faces=[];
  const shootRandom=rand(27643);
  const midrib=['#424b31','#39452e','#455334','#474833','#58563a'];
  const margins=['#6d7048','#5a6845','#6d6649','#495a39','#786b4f'];
  function point(x,y,z,shade,light=1) {
    stems.push(x,y,z);
    color.set(shade).multiplyScalar(light);
    colors.push(color.r,color.g,color.b);
    return stems.length/3-1;
  }
  function stalk(a,b,baseRadius,tipRadius,shade) {
    const start=stems.length/3;
    for(const [end,r] of [[a,baseRadius],[b,tipRadius]]) {
      for(let j=0;j<3;j++) {
        const angle=j*(2*PI/3);
        point(end[0]+r*cos(angle),end[1],end[2]+r*sin(angle),shade,.82+j*.11);
      }
    }
    for(let j=0;j<3;j++) {
      const k=start+j,n=start+(j+1)%3;
      faces.push(k,k+3,n,n,k+3,n+3);
    }
  }
  function blade(root,angle,r,variant) {
    const c=cos(angle),s=sin(angle),rise=r*(.28+shootRandom()*.56),droop=r*(.19+shootRandom()*.56);
    const start=stems.length/3;
    for(let i=0;i<5;i++) {
      const t=i*.25,h=rise*sin(t*PI*.93)-droop*t*t,l=r*t;
      for(const wing of [-1,0,1]) {
        const w=r*(.15+.046*sin(variant))*sin(t*PI)**.72*wing;
        const x=root[0]+l*c-w*s,z=root[2]+l*s+w*c;
        const shade=wing===0?midrib[variant%5]:margins[(variant+(wing>0?1:0))%5];
        point(x,root[1]+h+Math.abs(w)*.36+w*.34*sin(t*4.8+angle),z,shade,.70+t*.28+(wing>0?.09:0));
      }
      if(i) {
        const k=start+3*i;
        faces.push(k-3,k,k-2,k-2,k,k+1,k-2,k+1,k-1,k-1,k+1,k+2);
      }
    }
  }
  function seedhead(root,width) {
    const stagger=shootRandom()*PI*2,paper=['#d0bea1','#e1d9c1','#b5a789','#cec5a3','#ede6d1'];
    for(let j=0;j<12;j++) {
      const a=stagger+j*2.399,r=width*sqrt((j+.3)/12);
      const x=root[0]+r*cos(a),z=root[2]+r*sin(a);
      const y=root[1]+width*(.36+.32*(1-r/width))+(shootRandom()-.5)*width*.23;
      if(j%3===0)stalk(root,[x,y,z],width*.022,width*.011,'#83764e');
      const center=point(x,y-width*.054,z,'#b1a181');
      const size=width*(.24+.16*shootRandom()),rotation=shootRandom()*6.28,shade=paper[j%paper.length];
      for(let k=0;k<5;k++) {
        const a=rotation+k*PI*2/5,c=cos(a),s=sin(a);
        const left=point(x+size*(c*.65-s*.44),y+size*.22,z+size*(s*.65+c*.44),shade,.89);
        const tip=point(x+size*c,y+size*(.40+.3*shootRandom()),z+size*s,shade,1.08);
        const right=point(x+size*(c*.61+s*.45),y+size*.34,z+size*(s*.61-c*.45),shade,.96);
        faces.push(center,left,tip,center,tip,right);
      }
    }
  }
  const stands=[[15.40,7.452,.235,5,true],[15.48,7.475,.142,4,false],[15.76,7.486,.123,4,true],
    [15.92,7.493,.12,4,true],[16.02,7.51,.10,3,true],[15.12,7.24,.098,4,false],[14.93,6.99,.105,3,false],
    [14.03,7.44,.115,4,false],[13.62,7.69,.105,3,false],[13.28,6.67,.160,5,false],
    [12.69,6.15,.095,3,false],[11.27,7.30,.172,4,false],[10.78,7.42,.235,4,false]];
  for(let i=0;i<36;i++) {
    const x=9.54+shootRandom()*7.07,z=5.75+shootRandom()*1.71;
    if(z<stoneFront(x)-.17)stands.push([x,z,.075+shootRandom()*.13,2+Math.floor(shootRandom()*3),false]);
  }
  for(const [x,z,r,stalkCount,flowering] of stands) {
    const base=ground(x,z)+buildup(x,z),phase=shootRandom()*6.28;
    for(let j=0;j<stalkCount;j++) {
      const a=phase+j*2.399+shootRandom()*.55, h=r*(.57+.56*shootRandom());
      const foot=[x+.022*cos(a),base-.008,z+.022*sin(a)];
      const knee=[x+r*.17*cos(a),base+h*.51,z+r*.17*sin(a)];
      const stem=[x+r*.34*cos(a+.28),base+h,z+r*.34*sin(a+.28)];
      stalk(foot,knee,r*.011,r*.0075,'#697045');
      stalk(knee,stem,r*.0075,r*.0049,'#817851');
      for(let k=0;k<3;k++) {
        const t=.14+.25*k;
        const node=[foot[0]+(stem[0]-foot[0])*t,base+h*t,foot[2]+(stem[2]-foot[2])*t];
        blade(node,a+k*2.57,r*(.64-.145*k)*(.76+.41*shootRandom()),j+k);
      }
      if(flowering) seedhead(stem,r*(.14+.069*shootRandom()));
    }
  }
  const colonyRandom=rand(41397);
  const patchesOfGroundcover=[
    [12.56,6.34,.68,.44], [13.52,6.85,.54,.39], [14.03,5.87,.74,.57],
    [14.40,7.36,.63,.36], [15.32,6.24,.81,.49], [15.89,6.94,.53,.45],
    [16.43,6.12,.51,.44], [15.37,7.58,.46,.29], [16.42,7.45,.31,.23],
  ];
  const pebbleColors=['#777369','#8a8172','#9a8d7c','#6a675d','#a09884'];
  function coveredGround(x,z) {
    return z>5.28 && z<Math.min(7.84,stoneFront(x)-.098) && x<16.79
      && !inLawnBed(x,z,.13) && !onStair(x,z,.19)
      && Math.hypot(x-15,z-7.86)>.47 && Math.hypot(x-16.23,z-7.81)>.39;
  }
  function pebble(x,z,size,bearing) {
    const first=stems.length/3, height=size*(.18+.26*colonyRandom()), hue=pebbleColors[Math.floor(colonyRandom()*pebbleColors.length)];
    const rim=[];
    for(let i=0;i<5;i++) {
      const a=bearing+2*PI*(i+.22*colonyRandom())/5;
      const r=size*(.62+.36*colonyRandom());
      const px=x+r*cos(a),pz=z+r*sin(a)*.70;
      rim.push([px,pz]);
      point(px,litterSurface(px,pz)-.014,pz,hue,.69+.16*colonyRandom());
    }
    const crown=[x+size*.22*cos(bearing),z+size*.20*sin(bearing)];
    for(const [px,pz] of rim){
      const vx=.31*crown[0]+.69*px,vz=.31*crown[1]+.69*pz;
      point(vx,litterSurface(vx,vz)+height*(.45+.53*colonyRandom()),vz,hue,.91+.19*colonyRandom());
    }
    const top=point(crown[0],litterSurface(...crown)+height,crown[1],hue,1.05);
    for(let i=0;i<5;i++) {
      const a=first+i,b=first+(i+1)%5;
      faces.push(a,a+5,b,b,a+5,b+5,top,b+5,a+5);
    }
  }

  for(const [centerX,centerZ,span,depth] of patchesOfGroundcover) {
    const bearing=(colonyRandom()-.53)*.92;
    for(let plant=0;plant<27;plant++) {
      const angle=plant*2.399963+colonyRandom()*.62;
      const radial=sqrt(colonyRandom());
      const u=span*radial*cos(angle),v=depth*radial*sin(angle);
      const x=centerX+u*cos(bearing)-v*sin(bearing);
      const z=centerZ+u*sin(bearing)+v*cos(bearing);
      if(!coveredGround(x,z)) continue;
      const root=[x,litterSurface(x,z)+.006,z];
      const size=(.055+.170*colonyRandom()**1.5)*(1-.35*radial);
      const phase=colonyRandom()*2*PI;
      const count=3+Math.floor(colonyRandom()*4);
      for(let j=0;j<count;j++) {
        const a=phase+j*2.39996+.61*colonyRandom();
        const lift=size*(.13+.48*colonyRandom());
        const reach=size*(.20+.40*colonyRandom());
        const node=[x+reach*cos(a),root[1]+lift,z+reach*sin(a)];
        const y=Math.max(node[1],litterSurface(node[0],node[2])+.010);
        const leafNode=[node[0],y,node[2]];
        stalk(root,leafNode,.0018,.0009,'#667047');
        blade(leafNode,a,size*(.48+.55*colonyRandom()),plant+j);
      }
      if(plant%4===0) {
        const px=x+size*cos(phase), pz=z+size*sin(phase);
        if(coveredGround(px,pz)) pebble(px,pz,.019+.075*colonyRandom()**1.9,phase);
      }
    }
  }

  for(let i=0;i<74;i++) {
    const x=10.4+colonyRandom()*6.6,z=5.28+colonyRandom()*2.58;
    if(!coveredGround(x,z))continue;
    const a=colonyRandom()*PI*2,size=.08+.21*colonyRandom();
    const knot=(t,offset)=>{const xx=x+t*size*cos(a)-offset*sin(a),zz=z+t*size*sin(a)+offset*cos(a);
      return [xx,litterSurface(xx,zz)+.009,zz];};
    const knee=knot(.50,(colonyRandom()-.5)*size*.23);
    stalk(knot(0,0),knee,.005,.004,'#463c31');
    stalk(knee,knot(1,0),.004,.002,'#69523b');
    if(i%3===0)stalk(knee,knot(.78,size*.20),.003,.001,'#655342');
    if(i%4===0)pebble(x,z,.025+.032*colonyRandom(),a);
  }

  const crawlerColors=['#394930','#4f5c35','#53673c','#607348','#748157','#809067'];
  const crestPatches=[[14.68,7.53,.39,.18],[15.55,7.57,.35,.17],[15.88,7.79,.32,.16],
    [16.23,7.50,.29,.15],[16.36,7.10,.32,.22]];
  function broadBlade(root,bearing,length,tone) {
    const start=stems.length/3, dx=cos(bearing),dz=sin(bearing);
    const breadth=length*(.23+.082*colonyRandom()), twist=(colonyRandom()-.5)*.49;
    const height=length*(.18+.41*colonyRandom());
    point(...root,tone,.83);
    for(const [t,w] of [[.28,.88],[.67,.67]]) {
      const along=length*t, across=breadth*w;
      const centerY=root[1]+height*sin(t*PI)-length*.09*t;
      for(const wing of [-1,0,1]) {
        const elevation=centerY+abs(wing)*across*(-.37+twist*wing);
        point(root[0]+along*dx-wing*across*dz,elevation,root[2]+along*dz+wing*across*dx,tone,
          1.01-.18*abs(wing)+.15*wing*twist);
      }
    }
    point(root[0]+length*dx,root[1]-length*.07,root[2]+length*dz,tone,.86);
    for(const [a,b,c] of [[0,2,1],[0,3,2],[1,2,4],[4,2,5],[2,3,5],[5,3,6],[4,5,7],[5,6,7]]) {
      faces.push(start+a,start+b,start+c);
    }
  }
  for(const [cx,cz,rx,rz] of crestPatches) {
    for(let i=0;i<30;i++) {
      const angle=i*2.399963, r=sqrt(colonyRandom());
      const x=cx+rx*r*cos(angle),z=cz+rz*r*sin(angle);
      if(abs(z-wallEdge(x)-.34)<.195 || Math.hypot(x-15,z-7.86)<.52
        ||Math.hypot(x-16.23,z-7.81)<.37) continue;
      const across=z-stoneFront(x);
      if(abs(across)<.075) continue;
      const size=(.061+.122*colonyRandom()**1.48)*(1-.29*r);
      const root=[x,litterSurface(x,z)+.003,z];
      const direction=colonyRandom()*PI*2;
      for(let j=0;j<4;j++) {
        const bearing=direction+(.84+j*.76)*(i%2===0?1:-1);
        const travel=size*(.18+.39*colonyRandom());
        const px=x+travel*cos(bearing),pz=z+travel*sin(bearing);
        const y=Math.max(root[1],litterSurface(px,pz))+.009+size*(.15+.38*colonyRandom());
        const node=[px,y,pz];
        stalk(root,node,.0019,.0009,'#667047');
        const tone=crawlerColors[Math.floor(colonyRandom()*crawlerColors.length)];
        broadBlade(node,bearing,size*(.58+.52*colonyRandom()),tone);
      }
    }
  }

  // Shallow hollows beside the beds collect wood chips, leaf skeletons and small low-growing plants.
  const vergeRandom=rand(69317);
  const fragments=['#786447','#70513a','#92805e','#89734e','#624d38','#a18a62','#625436'];
  const mossTones=['#697552','#72805a','#829062','#62704d','#657748'];
  function offBed(x,z) {
    for(const [cx,cz] of [[14.38,8.79],[11.28,9.17]]) {
      if(abs(x-(cx-.16))<1.38 && abs(z-cz+(x-cx)*.121)<.52)return false;
    }
    return Math.hypot(x-15,z-7.86)>.34 && Math.hypot(x-16.23,z-7.81)>.36
      && abs(z-wallEdge(x)-.34)>.14 && !onStair(x,z,.12);
  }
  for(let patch=0;patch<208;patch++) {
    if ((patch & 15) === 0) await yieldBuild();
    const cx=11.15+vergeRandom()*5.82,cz=7.70+vergeRandom()*2.49;
    const spread=.08+.21*vergeRandom(),angle=vergeRandom()*PI*2;
    for(let n=0;n<12;n++) {
      const a=vergeRandom()*PI*2,r=spread*sqrt(vergeRandom());
      const x=cx+r*cos(a),z=cz+r*sin(a)*.70;
      if(!offBed(x,z))continue;
      const y=litterSurface(x,z)+.004;
      const extent=.028+.095*vergeRandom()**1.35, bearing=angle+(vergeRandom()-.5)*4.9;
      if(patch%5<3 && n%3!==0){
        const root=[x,y,z];
        for(let l=0;l<4;l++) {
          const direction=bearing+l*1.91;
          broadBlade(root,direction,extent*(.48+.65*vergeRandom()),mossTones[(patch+l)%mossTones.length]);
        }
      } else if(n===4 && patch%3===0) {
        pebble(x,z,extent*.72,bearing);
      } else {
        const c=cos(bearing),b=sin(bearing),first=stems.length/3,shade=fragments[(n+patch)%fragments.length];
        for(const [along,across,lift,brightness] of [[-.48,0,.03,.69],[-.17,-.22,.13,.83],
          [.03,.02,.23,1.04],[.18,-.19,.08,.91],[.54,.02,.22,.85],[.07,.23,.055,.72],[-.22,.16,.03,.68]]) {
          const xx=x+extent*(along*c-across*b),zz=z+extent*(along*b+across*c);
          point(xx,litterSurface(xx,zz)+.005+extent*lift,zz,shade,brightness);
        }
        for(const [a,b,c] of [[0,1,2],[1,3,2],[2,3,4],[2,4,5],[2,5,6],[0,2,6]])
          faces.push(first+a,first+b,first+c);
      }
    }
  }

  const herbGeometry=new T.BufferGeometry();
  herbGeometry.setAttribute('position',new T.Float32BufferAttribute(stems,3));
  herbGeometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
  herbGeometry.setIndex(faces);herbGeometry.computeVertexNormals();
  const herbs=new T.Mesh(herbGeometry,new T.MeshStandardMaterial({roughness:.97,side:T.DoubleSide,vertexColors:true,envMapIntensity:.30}));
  herbs.receiveShadow=true;
  scene.add(herbs);
  return herbs.material;
}
