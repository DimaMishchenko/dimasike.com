// The street is below the garden. Keep the distant context in a few shared
// batches, with soft contact shadows outside the terrace's shadow camera.
export function streetSurface(T, grass, seasonalLitter, winterCover) {
  const image = document.createElement('canvas');
  image.width = image.height = 768;
  const ctx = image.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, image.width, image.height);
  ctx.setTransform(12, 0, 0, 12, 24 * 12, 42 * 12);
  const shadeMap = new T.CanvasTexture(image);
  shadeMap.flipY = false;
  function shade(x, z, width, depth, strength) {
    ctx.save();
    ctx.translate(x, z);
    ctx.scale(width, depth);
    const wash = ctx.createRadialGradient(0, 0, 0, 0, 0, 1);
    wash.addColorStop(0, 'rgba(0,0,0,' + strength + ')');
    wash.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = wash;
    ctx.fillRect(-1, -1, 2, 2);
    ctx.restore();
  }

  const ground = new T.MeshStandardMaterial({ color: '#b3b893', map: grass, roughness: .96 });
  ground.onBeforeCompile = shader => {
    Object.assign(shader.uniforms, { shadeMap: {value: shadeMap}, seasonalLitter, winterCover });
    shader.vertexShader = 'varying vec3 lanePoint;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n lanePoint=position;');
    shader.fragmentShader = `
      varying vec3 lanePoint;
      uniform sampler2D shadeMap;
      uniform float seasonalLitter, winterCover;
      float grain(vec2 p) {
        vec2 i=floor(p), t=fract(p);
        vec4 u=i.x+vec4(0.,1.,0.,1.), v=i.y+vec4(0.,0.,1.,1.);
        vec4 n=fract(sin(53.3*u+197.9*v)*39287.1);
        t=t*t*(3.-2.*t);
        return mix(mix(n.x,n.y,t.x),mix(n.z,n.w,t.x),t.y);
      }
    ` + shader.fragmentShader.replace('#include <map_fragment>', `
      #include <map_fragment>
      vec2 p=lanePoint.xz;
      vec2 uv=(p+vec2(24.,42.))/64.;
      vec2 margin=min(uv,1.-uv);
      float contact=mix(1.,texture2D(shadeMap,uv).r,smoothstep(.0,.032,min(margin.x,margin.y)));
      float drift=grain(p*.49);
      float grass=grain(p*2.7+.61*drift);
      float speck=grain(p*27.3);
      float ruts=grain(p*vec2(3.2,.73));
      vec3 meadow=texture2D(map,mat2(.71,-.54,.54,.71)*p+.09*drift).rgb;
      vec3 turf=mix(diffuseColor.rgb,meadow*vec3(.39,.30,.23),.41);
      float fading=smoothstep(.35,.91,seasonalLitter);
      vec3 dry=mix(vec3(.122,.114,.046),vec3(.205,.172,.094),grass);
      turf=mix(turf,dry,.20+.26*drift+.31*fading);
      turf*=.71+.30*grass+.22*drift;
      float snowCover=smoothstep(.22,.82,.22*grass+.34*drift+.31*grain(p*1.73)+.13*speck);
      turf=mix(turf,vec3(.51,.53,.52)*(.87+.16*speck),winterCover*(.18+.75*snowCover));
      // Short path from the side entrance to a rounded end on the lane.
      float path=abs(p.y+2.55+.035*(p.x-11.));
      float side=max(abs(p.x-11.77)-.70,abs(p.y+2.1)-3.91);
      float walk=max(path-.59,max(11.4-p.x,p.x-18.0));
      float paving=1.-smoothstep(-.04,.01,min(walk,side)+.035*(grass-.5));
      vec2 joints=abs(fract(p*vec2(1.48,1.66)+.22)-.5);
      float joint=1.-smoothstep(.007,.019+fwidth(p.x),min(joints.x,joints.y));
      vec3 stone=vec3(.22,.211,.183)*(.76+.18*speck+.21*drift-.25*joint);
      turf=mix(turf,stone,paving);

      float laneX=p.x-19.75-.062*(p.y+12.);
      float lane=length(vec2(laneX,max(p.y+2.69,0.)))-2.84;
      float across=abs(p.y+30.2+.034*(p.x-19.8))-3.17;
      float edge=min(lane,across);
      float tracks=abs(abs(laneX)-.87);
      float worn=(1.-smoothstep(.02,.39,tracks))*(.4+.6*ruts);
      float wash=.79+.145*drift+.12*grass+.14*speck+.052*worn;
      vec3 asphalt=vec3(.093,.092,.090)*wash;
      float gutter=1.-smoothstep(.06,.22,abs(edge+.15));
      asphalt*=1.-.33*gutter;
      vec2 slab=vec2(p.y*.82,edge*2.26);
      vec2 gaps=abs(fract(slab+.29)-.5);
      float seam=1.-smoothstep(.006,.019+fwidth(edge)*.78,min(gaps.x,gaps.y));
      vec3 sidewalk=vec3(.25,.238,.218)*(.84+.16*speck+.11*drift-.23*seam);
      float lip=1.-smoothstep(.021,.071,abs(edge-.07));
      sidewalk=mix(sidewalk,vec3(.37,.354,.31),.72*lip);
      vec2 cover=p-vec2(19.72,-3.78);
      float grate=length(cover);
      asphalt=mix(asphalt,vec3(.043,.043,.039)*(.90+.37*speck),1.-smoothstep(.295,.32,grate));
      asphalt+=.047*(1.-smoothstep(.006,.024,abs(grate-.248)));
      diffuseColor.rgb=mix(turf,sidewalk,1.-smoothstep(.94,.99,edge+.042*(grass-.5)));
      diffuseColor.rgb=mix(diffuseColor.rgb,asphalt,1.-smoothstep(-.035,.014,edge));
      diffuseColor.rgb*=mix(1.,contact,1.-.46*winterCover);
    `);
  };
  return { ground, shade, shadeMap };
}

// Secondary facades have real rooflines and deep reveals, including the
// gabled ends seen from the lawn. Window trims share one instanced material.
export async function buildStreet({ T, random, yieldBuild, instance, boxGeo, stem, spray, foliage, evergreen,
  base, verge, ridge, shade, houses }) {
  const finish = new T.MeshStandardMaterial({ color: 0xffffff, roughness: .88, envMapIntensity: .65 });
  finish.onBeforeCompile = shader => {
    shader.vertexShader = 'varying vec3 detailPoint, detailSize, local;\n' + shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
        local=position;
        detailPoint=(instanceMatrix*vec4(position,1.)).xyz;
        detailSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));`);
    shader.fragmentShader = 'varying vec3 detailPoint, detailSize, local;\n' + shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        float weather=sin(detailPoint.y*39.+sin(detailPoint.x*11.)+cos(detailPoint.z*19.))*.021;
        float east=abs(dot(normalize(vNormal),viewMatrix[0].xyz));
        float tall=smoothstep(.6,1.3,detailSize.y);
        float fine=1.-smoothstep(.067,.10,min(detailSize.x,detailSize.z));
        float glass=step(.02,diffuseColor.b-diffuseColor.r+.012)*tall*fine;
        float seam=fract((detailPoint.x+detailPoint.z)*10.83);
        float u=mix(local.x,local.z,east);
        float curtains=smoothstep(.31,.38,abs(u)+.04*sin(76.*u));
        vec3 reflections=mix(vec3(.021,.028,.026),vec3(.078,.106,.114),smoothstep(-.45,.41,local.y));
        vec3 glazed=reflections+diffuseColor.rgb*(.18+.86*curtains);
        float shadow=1.-.33*smoothstep(.32,.50,local.y);
        float lowerWall=1.-.29*(1.-smoothstep(-.48,-.25,local.y))*tall;
        float courses=mix(.89+.07*seam,1.,smoothstep(.09,.16,detailSize.y));
        diffuseColor.rgb=mix(diffuseColor.rgb*.76,glazed,glass)
          *(1.+weather)*courses*lowerWall*mix(1.,shadow,tall);`);
  };
  const clay = ['#895c4b', '#a16b53', '#795146', '#72777a', '#8d5744'];
  const renders = ['#dbd2bd', '#ae9f8d', '#c4b69d', '#c8bfb0', '#b48f74'];
  const panes = ['#465052', '#717575', '#53595a', '#464945', '#85877e'];
  const pick = colors => colors[Math.floor(random() * colors.length)];
  const detail = (x, y, z, w, h, d, color, pitch = 0) =>
    instance(boxGeo, finish, x, y, z, w, h, d, pitch, 0, 0, color, 'streetscape');
  const gable = new T.BufferGeometry();
  gable.setAttribute('position', new T.Float32BufferAttribute([
    -.5,0,-.5, -.5,0,.5, -.5,1,0, .5,0,-.5, .5,1,0, .5,0,.5,
  ], 3));
  gable.computeVertexNormals();
  // A slit of sky under a floating house is visible from the upper steps.
  // Sink each foundation to the lowest corner of its sloping plot.
  function facade(x, z, w, d, eave, existing) {
    const bottom = Math.min(...[-1, 1].flatMap(a => [-1, 1].map(b => base(x + a*w/2, z + b*d/2)))) - .22;
    const floors = Math.max(2, Math.floor((eave - bottom) / 2.45));
    const wall = pick(renders);
    const roof = pick(clay);
    const pitch = .20 + .06 * random();
    const half = d * .5 + .21;
    const top = eave + half * pitch;
    if (!existing) {
      detail(x, (eave + bottom) / 2, z, w, eave - bottom, d, wall);
      instance(gable, finish, x, eave, z, w, d * pitch / 2, d, 0, 0, 0, wall, 'streetscape');
      for (const sign of [-1, 1]) {
        detail(x, (eave + top) / 2, z + sign * half / 2, w + .39, .16,
          Math.hypot(half, half * pitch) + .05, roof, sign * Math.atan(pitch));
      }
      detail(x, top + .04, z, w + .42, .12, .21, roof);
      detail(x + w * .28, top + .17, z - .84, .51, 1.21, .56, wall);
      detail(x + w * .28, top + .8, z - .84, .63, .10, .68, '#615953');
    }
    const plinth = Math.max(.69, base(x,z) - bottom + .32);
    detail(x, bottom + plinth * .5, z, w + .07, plinth, d + .07, '#8e897e');
    detail(x, eave - .11, z, w + .17, .18, d + .19, '#aaa292');
    detail(x, eave - .23, z, w + .12, .08, d + .135, '#71695c');
    for (const sign of [-1, 1]) {
      detail(x + sign * (w * .5 - .13), (eave + bottom) / 2, z + d/2 + .066,
        .092, eave - bottom, .094, '#666966');
    }
    // Local u follows the face. The narrow end toward the street would
    // otherwise read as a blank wall from the steps.
    function bay(u, y, side, door) {
      const px = side ? x + side * w/2 : x + u;
      const pz = side ? z + u : z + d/2;
      function trim(dx, dy, inset, width, height, depth, color) {
        detail(px + (side ? side * inset : dx), y + dy, pz + (side ? dx : inset),
          side ? depth : width, height, side ? width : depth, color);
      }
      const bh = door ? 2.16 : 1.36;
      const bw = door ? 1.18 : .92 + random() * .30;
      trim(0, 0, .04, bw + .18, bh + .18, .085, '#d6d3c7');
      trim(0, 0, .09, bw, bh, .06, door ? '#64574a' : pick(panes));
      trim(0, -.5 * bh - .071, .105, bw + .26, .08, .27, '#b8b7ab');
      if (door) {
        trim(0, .34, .15, .81, .80, .04, '#424b48');
        trim(0, 1.27, .33, 1.74, .11, .83, '#6d6c65');
      } else {
        trim(-.12, 0, .139, .051, bh, .051, '#c8c8bd');
        if (random() < .36) trim(0, .47, .132, bw, .29, .039, '#9d9c8c');
      }
    }
    const side = x > 19.5 ? -1 : 1;
    for (let k = 0; k < floors; k++) {
      const y = eave - 1.47 - k * 2.42;
      for (const dz of [-.29, 0, .29]) {
        const door = dz === 0 && k === floors - 1 && existing;
        bay(dz * d, door ? base(x + side * w/2, z) + 1.13 : y, side, door);
      }
      if (!existing) {
        const count = Math.floor(w / 2.2);
        for (let i=0; i<count; i++) bay(((i + .5)/count - .5) * w, y, 0, false);
      }
    }
    shade(x, z, w, d, .85);
  }
  for (const [x, z, w, d, eave] of houses) facade(x, z, w, d, eave, true);
  for (const spec of [
    [10.5,-17.8,7.6,6.6,4.0], [1.9,-16.9,8.8,7.2,5.6], [-8.7,-19.4,8.5,6.1,3.8],
    [-18.5,-18.7,9.3,6.4,4.6], [-23.8,-7.2,9.8,6.8,4.2], [-27,5.8,11,7.3,6.2],
    [28.2,-19.9,8.6,6.8,5.2], [40,-1.7,7.5,6.5,4.1], [34.3,9.1,9.1,6.6,4.9],
    [-12,-40.7,10,7.8,5.9], [1.7,-42.3,9.4,8.1,4.3], [12.4,-43,10.8,7.6,6.1],
    [24.5,-44.5,10,8.4,5.2], [37.6,-40.8,11,6.7,4.4],
  ]) {
    facade(...spec, false);
    await yieldBuild();
  }
  // Slim fixtures and exit paths along the lane give a sense of its scale.
  for (const z of [-5.2, -16.9, -27.6]) {
    const x = 19.75 + .062 * (z + 12) - 3.40;
    const y = base(x,z);
    detail(x, y + 1.94, z, .082, 4.12, .082, '#555b56');
    detail(x, y + .33, z, .16, .87, .16, '#484c48');
    detail(x + .24, y + 4, z, .57, .071, .082, '#555b56');
    detail(x + .61, y + 4, z, .53, .096, .29, '#646663');
    detail(x + .61, y + 3.94, z, .43, .052, .20, '#dddacb');
    shade(x,z,.44,.49,.52);
  }

  const twig = (a,b,r) => {
    const from = new T.Vector3(...a), delta = new T.Vector3(...b).sub(from);
    const mid = from.addScaledVector(delta,.5);
    const length = delta.length();
    const pitch = Math.atan2(delta.z,delta.y);
    const roll = -Math.asin(delta.x/length);
    instance(stem, finish, mid.x,mid.y,mid.z,r,length,r,pitch,0,roll,'#63584a','streetscape');
  };
  const tones = ['#799064','#728760','#687952','#859550','#778453','#62764f'];
  function crown(x,y,z,r,h,n,conifer) {
    const pigment = new T.Color(pick(tones));
    const tint = new T.Color();
    for (let i=0; i<n; i++) {
      const t = (i+.5)/n;
      const extent = Math.sqrt(random()) * r * (conifer ? (1-t)**.60 : Math.sin(Math.PI*t)**.52);
      const a = i * 2.39996 + random() * .51;
      const size = r * (.40 + random() * .37) * (conifer ? 1-.52*t : .90);
      tint.copy(pigment).multiplyScalar((.54+.62*t)*(.77+.40*random()));
      instance(spray, conifer ? evergreen : foliage, x+Math.sin(a)*extent, y+(t-.5)*h, z+Math.cos(a)*extent,
        size, size*(.72+.38*random()), size, .12+random()*.91, a, random()-.5, tint,
        conifer ? 'vergeEvergreen' : 'vergeBrush');
    }
  }
  function tree(x,z,h,r,conifer=false,ground=base) {
    const y = ground(x,z);
    const core = [x+.13,y+h*.51,z-.21];
    twig([x,y-.27,z],core,h*.025);
    twig(core,[x+.22,y+h*.87,z-.08],h*.015);
    for(let i=0;i<5;i++) {
      const a = i*2.4+x;
      twig(core,[x+Math.cos(a)*r*.69,y+h*(.62+random()*.23),z+Math.sin(a)*r*.71],.056);
    }
    crown(x,y+h*(conifer ? .57 : .70),z,r,h*(conifer ? .75 : .54),conifer ? 60 : 47,conifer);
    shade(x,z,r*1.14,r*1.16,.54);
    shade(x+r*.86,z+r*.26,r*1.64,r*1.4,.51);
  }
  for (const a of [[13.4,-8.6,5.9,1.81],[15.2,-13,4.7,1.58],[11.3,-10,5.6,1.48,true],
    [14.3,-22,5.2,1.97],[23.6,-4.5,5.7,1.63],[26.8,-1.97,6.2,2.1],
    [29.9,1.2,6.1,1.83,true],[32.6,-6.8,7,2.18],[22.87,-13.7,5.44,1.68],
    [-12.5,.4,6.2,1.63,true],[-16,2.6,7.5,2.73],[-9.2,2.7,6.9,2.28],[-5.7,1.8,5.6,1.72],
    [24.7,4.5,5.5,2.3],[27,8.4,6.1,2.7],[-13.3,9.2,6.8,2.7]]) tree(...a);
  // Keep the near boundary low enough to see the beds and paths from
  // the overhead camera. More distant crowns break up the parcel outline.
  for (const [x,z,h,r] of [[-2.8,9.4,4.32,1.97],[-6.3,9.2,5.47,2.22],
    [-8.7,12.7,6.5,2.62],[-5.37,15.2,6.8,2.42],[.46,18.9,4.37,1.96],
    [5.1,20.8,4.1,2.25],[9,21.5,4.54,2.43],[13.2,22.72,4.4,2.16],
    [19.9,19.36,4.15,2.17],[25.4,15.6,4.53,2.23]]) {
    tree(x,z,h,r,x < -3,z<11.06?verge:ridge);
  }
  for (let i=0; i<10; i++) tree(-11.5-random()*9,5.5+random()*15,4+random()*4,2.1+random(),i%3===0);
  for (const [x,z,r] of [[13.5,-1.7,1.36],[15.4,-4.8,1.23]]) {
    shade(x,z,r,r,.62);
    shade(x+1.6,z+.71,r*1.54,r*1.28,.39);
  }
  for (let i=0; i<47; i++) {
    const angle = i * 2.39996;
    const range = 39 + random() * 18;
    const x = 9 + Math.cos(angle)*range, z = 2 + Math.sin(angle)*range;
    if (z > 7 && x > -14 && x < 29 || Math.abs(z+30) < 3.6) continue;
    tree(x,z,6+random()*5,2.4+random()*1.7,i%3===0);
    if (i%6===0) await yieldBuild();
  }

  function hedge(x,z,ex,ez,h,r,ground) {
    const n = Math.ceil(Math.hypot(ex-x,ez-z)/r);
    for (let i=0; i<=n; i++) {
      const t = i/n;
      const px=x+(ex-x)*t+(random()-.5)*.24;
      const pz=z+(ez-z)*t+(random()-.5)*.24;
      const y=ground(px,pz);
      const rise=h*(.70+.39*random());
      crown(px,y+rise*.42,pz,r*(.85+.22*random()),rise,14,i%3===0);
      shade(px,pz,r*1.59,r*1.59,.66);
    }
  }
  for (const row of [[11.7,-.85,13.2,.92,.72,.44],[12.5,1.74,17.4,1.63,1.14,.65],
    [16,-3.91,15.25,-11.03,1.13,.53],[23.75,-1,30.77,-2.8,1.3,.73],
    [-2.4,1.58,-9.6,2.5,1.4,.74],[12.02,-12.1,3.1,-11.42,1.21,.86]]) hedge(...row,base);
  for (const row of [[18.71,3.39,18.77,7.4,1.96,.68],[19.1,6.61,21.8,10.23,1.49,.97],
    [-.61,3.72,-1.93,8.6,1.42,.84],[21.4,4.1,24.9,6.4,1.87,1.08]]) hedge(...row,verge);
  for (const row of [[-8.6,11.9,1.9,12.7,1.37,1.12],[3.3,13.38,11.5,12.6,1.44,.95],
    [11.4,14.05,19.9,13.7,1.83,1.12]]) hedge(...row,ridge);
}
