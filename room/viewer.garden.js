import { nextTask, prepareGraphics } from './viewer.render-batch.js?v=14';
import { loadModule } from './load-module.js?v=1';
import { gardenFraming } from './viewer.navigation.js?v=10';

const [
  { gardenLife },
  { buildStreet, streetSurface },
  { createGardenFlora, plantNormals },
  { addUpperLitter, createUpperDuff },
  { fadeMaterial },
] = await Promise.all([
  loadModule('./garden-life.js?v=3'),
  loadModule('./garden-context.js?v=3'),
  loadModule('./garden-flora.js?v=9'),
  loadModule('./garden-upper-litter.js?v=10'),
  loadModule('./viewer.walk.js?v=10'),
]);

const site = {
  width: 18.18,
  depth: 11.06,
  deck: { left: 5.2, right: 10.65, back: -1.65, front: 2.2 },
  deckSteps: { left: 6.70, right: 8.05 },
  stair: { left: 17.17, right: 17.99, start: 4.18, tread: .315, count: 11 },
};

const eyeHeight = 1.55;
const texturePreviews = [
  'garden-grass.webp', 'garden-grass-normal.jpg', 'garden-crafted-ground-fibers.webp', 'garden-crafted-ivy-floor.webp',
  'garden-crafted-deck.webp', 'garden-crafted-deck-normal.webp', 'garden-crafted-gravel.webp', 'garden-crafted-gravel-normal.webp',
  'garden-mulch.webp', 'garden-mulch-normal.jpg', 'garden-crafted-paving.webp', 'garden-stone.webp',
  'garden-stone-normal.jpg', 'garden-crafted-upper-bed-details.webp', 'garden-crafted-leafmould.webp', 'garden-crafted-stair-grit.webp',
];
const viewStations = {
  // Look out from under the lights. Walking straight ahead clears both
  // edges of the planter and crosses the full length of the steps.
  terrace: [[9.8, .29], [6.17, .73, 3.73], 66, 90],
  lawn: [[10.8, 4.29], [8.17, .82, 1.52], 62, 72],
  lawnPortrait: [[10.95, 4.34], [8.45, 1.12, .7], 92, 92],
  upper: [[17.10, 9.18], [13.70, 2.25, 5.84], 57, 66],
};

const seasons = {
  spring: { sky: '#c5dbe0', sun: '#fff2d6', light: 2.35, ground: '#778b53', ivy: '#597446', leaves: '#829e5c', grass: '#819d55', bloom: .88, foliage: .92, snow: 0 },
  summer: { sky: '#c8dce4', sun: '#fff2d5', light: 2.65, ground: '#6c814c', ivy: '#536c46', leaves: '#69844d', grass: '#849952', bloom: 1, foliage: 1, snow: 0 },
  autumn: { sky: '#d3dad6', sun: '#ffe1b3', light: 2.12, ground: '#818151', ivy: '#526035', leaves: '#bc854c', grass: '#81945c', bloom: .35, foliage: .75, snow: 0 },
  winter: { sky: '#d9e3e7', sun: '#f3eddf', light: 1.72, ground: '#8a8b73', ivy: '#3e5544', leaves: '#6f735e', grass: '#aeb7a7', bloom: 0, foliage: .04, snow: .66 },
};

function randomSequence(seed) {
  return () => {
    seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
    return seed / 4294967296;
  };
}

function surface(T, type) {
  const size = 256;
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext('2d');
  const pixels = ctx.createImageData(size, size);
  const random = randomSequence(5917);
  function field(nx, ny) {
    const values=Array.from({ length:nx*ny }, () => random());
    const smooth = t => t*t*(3-2*t);
    return (x,y) => {
      const u=x*nx/size,v=y*ny/size;
      const i=Math.floor(u),j=Math.floor(v),s=smooth(u-i),t=smooth(v-j);
      const at=(a,b)=>values[(a%nx)+(b%ny)*nx];
      return (at(i,j)*(1-s)+at(i+1,j)*s)*(1-t)+(at(i,j+1)*(1-s)+at(i+1,j+1)*s)*t;
    };
  }
  const broad = field(7,7), medium = field(22,22), grain = field(6,140);
  for (let y = 0; y < size; y++) {
    for (let x = 0; x < size; x++) {
      const broadTone=broad(x,y), mid=medium(x,y), fine=random();
      const amount = type === 'cloth' ? .88 + broadTone*.035 + mid*.036 + fine*.035
        : type === 'wood' ? .73 + broadTone * .09 + grain(x,y)*.15 + fine*.025
        : type === 'stone' ? .79 + broadTone*.035 + mid*.045 + fine*.105
          : .64 + broadTone*.13 + mid*.12 + fine*.10;
      const index = (x + y * size) * 4;
      pixels.data[index] = amount * 255;
      pixels.data[index + 1] = amount * 250;
      pixels.data[index + 2] = amount * 238;
      pixels.data[index + 3] = 255;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  const texture = new T.CanvasTexture(canvas);
  texture.wrapS = texture.wrapT = T.RepeatWrapping;
  texture.colorSpace = T.SRGBColorSpace;
  texture.anisotropy = 4;
  return texture;
}

function slope(z) {
  const bank = Math.max(0, Math.min(1, (z - 4.49) / 1.87));
  const upper = Math.max(0, Math.min(1, (z - 6.36) / 1.35));
  return .37 + 1.01 * Math.pow(bank, .88) + .58 * upper + .17*Math.max(0,Math.min(3.2,z-7.8));
}

export async function createGarden(T, loader, onProgress, isCurrent = () => true) {
  async function loadImage(file, priority = 'auto') {
    const image = new Image();
    image.fetchPriority = priority;
    image.src = new URL(file, import.meta.url).href;
    await image.decode();
    return image;
  }
  const previewAtlas = loadImage('./garden-texture-previews.webp?v=1', 'high').catch(() => null);
  const deferredTextures = new Array(texturePreviews.length);
  async function loadTexture(file, color = false) {
    const index = texturePreviews.indexOf(file.slice(2).split('?')[0]);
    const atlas = index >= 0 ? await previewAtlas : null;
    let image;
    if (atlas) {
      const size = atlas.naturalWidth / 4;
      image = document.createElement('canvas');
      image.width = image.height = size;
      image.getContext('2d').drawImage(atlas, index % 4 * size, Math.floor(index / 4) * size,
        size, size, 0, 0, size, size);
    } else image = await loadImage(file);
    const map = new T.Texture(image);
    // Projected photographs use Three's default clamp-to-edge sampling.
    if (!/garden-(skylight|patio-reflection|west-render)/.test(file)) map.wrapS = map.wrapT = T.RepeatWrapping;
    map.anisotropy = 4;
    if (color) map.colorSpace = T.SRGBColorSpace;
    map.needsUpdate = true;
    if (atlas) deferredTextures[index] = { file, map, preview: image };
    return map;
  }
  const assetJobs = [
    () => new T.RGBELoader().loadAsync(new URL('./garden-light-pmrem.hdr', import.meta.url).href),
    () => new T.RGBELoader().loadAsync(new URL('./garden-reflections-pmrem.hdr', import.meta.url).href),
    () => loader.loadAsync(new URL('./garden-shrub.glb?v=2', import.meta.url).href),
    () => loader.loadAsync(new URL('./garden-trees.glb', import.meta.url).href),
    () => loadTexture('./garden-grass.webp', true),
    () => loadTexture('./garden-grass-normal.jpg'),
    () => loadTexture('./garden-crafted-gravel.webp', true),
    () => loadTexture('./garden-crafted-gravel-normal.webp'),
    () => loadTexture('./garden-boards.webp', true),
    () => loadTexture('./garden-boards-normal.jpg'),
    () => loadTexture('./garden-plaster.webp', true),
    () => loadTexture('./garden-plaster-normal.jpg'),
    () => loadTexture('./garden-stone.webp', true),
    () => loadTexture('./garden-stone-normal.jpg'),
    () => loadTexture('./garden-ivy.webp', true),
    () => loadTexture('./garden-ivy-normal.jpg'),
    () => loadTexture('./garden-crafted-ivy-floor.webp', true),
    () => loadTexture('./garden-crafted-ground-fibers.webp'),
    () => loadTexture('./garden-mulch.webp', true),
    () => loadTexture('./garden-mulch-normal.jpg'),
    () => loadTexture('./garden-crafted-paving.webp', true),
    () => loadTexture('./garden-crafted-deck.webp', true),
    () => loadTexture('./garden-crafted-deck-normal.webp'),
    () => loadTexture('./garden-crafted-planter-render.webp', true),
    () => loadTexture('./garden-crafted-gazebo-cloth.webp', true),
    () => loadTexture('./garden-crafted-upper-bed-details.webp',true),
    () => loadTexture('./garden-crafted-leafmould.webp',true),
    () => loadTexture('./garden-crafted-stair-grit.webp?v=2',true),
    () => loadTexture('./garden-skylight.png?v=4'),
    () => loadTexture('./garden-west-render.webp', true),
    () => loadTexture('./garden-patio-reflection.webp', true),
    () => loader.loadAsync(new URL('./garden-duck.glb?v=1', import.meta.url).href),
  ];
  const assets = new Array(assetJobs.length);
  let nextAsset = 0;
  let loadedAssets = 0;
  let failure;
  onProgress?.(loadedAssets, assets.length);
  await Promise.all(Array.from({length:4}, async () => {
    while (!failure && isCurrent() && nextAsset < assetJobs.length) {
      const cursor = nextAsset++;
      try {
        assets[cursor] = await assetJobs[cursor]();
        if (!failure) onProgress?.(++loadedAssets, assets.length);
      } catch (error) {
        failure ??= {error};
      }
    }
  }));
  if (!isCurrent()) return;
  if (failure) throw failure.error;
  const [environment, windowReflection, shrub, treeAsset,
    grassMap, grassNormal, aggregateMap, aggregateNormal, boardMap, boardNormal, plasterMap, plasterNormal,
    stoneWallMap, stoneWallNormal, ivyMap, ivyNormal, ivyFloor, groundFibers, mulchMap, mulchNormal,
    pavingMap, deckMap, deckNormal, renderMap, clothMap, bedDetailMap, leafMouldMap, stairGrit, skylightMap, westRender, patioReflection,
    duckModel] = assets;
  const assetTextures = assets.filter(asset => asset.isTexture);
  const details = deferredTextures.filter(Boolean);
  let detailQueue = details.slice();
  let generation = 0;
  function hasPendingTextures() {
    return detailQueue.length > 0;
  }
  async function refineTexture(renderer, canUpload) {
    const revision = generation;
    const next = detailQueue[0];
    if (!next) return false;
    const image = next.image ?? await loadImage(next.file, 'low').catch(() => null);
    if (revision !== generation || next !== detailQueue[0]) return false;
    if (!image) {
      detailQueue.shift();
      return false;
    }
    if (!canUpload()) {
      next.image = image;
      return false;
    }
    next.map.dispose();
    next.map.image = image;
    next.image = null;
    next.map.needsUpdate = true;
    renderer.initTexture(next.map);
    detailQueue.shift();
    return true;
  }
  skylightMap.minFilter=skylightMap.magFilter;
  skylightMap.generateMipmaps=false;
  skylightMap.anisotropy=1;
  let sliceStarted = performance.now();
  async function yieldBuild(continueWork = isCurrent) {
    if (performance.now() - sliceStarted < 8) return;
    await nextTask();
    if (!continueWork()) throw new DOMException('Garden entry cancelled', 'AbortError');
    sliceStarted = performance.now();
  }
  const scene = new T.Scene();
  const woodlandLayer = 1;
  const woodlandOpacity = { value: 1 };
  environment.mapping = windowReflection.mapping = T.CubeUVReflectionMapping;
  scene.environment = environment;
  scene.environmentRotation.y = -.45;
  scene.background = new T.Color();
  scene.fog = new T.FogExp2('#c8dce4', .022);
  // Keep the entire skydome inside the frustum, including the far side of
  // the street when the visitor is orbiting from above the trees.
  const far = 114;
  const skyImage = document.createElement('canvas');
  skyImage.width = 512;
  skyImage.height = 256;
  const skyContext = skyImage.getContext('2d');
  const skyMap = new T.CanvasTexture(skyImage);
  skyMap.colorSpace = T.SRGBColorSpace;
  const skyDome = new T.Mesh(new T.SphereGeometry(76,48,28), new T.MeshBasicMaterial({
    map: skyMap, side: T.BackSide, fog: false, toneMapped: false,
  }));
  skyDome.position.set(9,0,4);
  scene.add(skyDome);
  const sun = new T.DirectionalLight('#fff2d5', 2.65);
  sun.position.set(-6.5, 12, -1.4);
  sun.target.position.set(8, 0, 3);
  sun.castShadow = true;
  sun.shadow.mapSize.set(2048, 2048);
  Object.assign(sun.shadow.camera, { left: -12, right: 12, top: 17, bottom: -10, near: .5, far: 32 });
  sun.shadow.bias = -.00027;
  sun.shadow.normalBias = .014;
  const ambient = new T.HemisphereLight('#e7f2ff', '#b6a48b', 1.16);
  scene.add(sun, sun.target, ambient);
  const random = randomSequence(16431);
  const material = (color, extra) => new T.MeshStandardMaterial({ color, roughness: .85, ...extra });
  const windStrength = {value:0}, windTime = {value:0};
  const daylightTint = { value: new T.Color() };
  const nightFill = { value: new T.Color() };
  const lamplight = { value: 0 };
  // Scale baked sky and bounce light before tone mapping. Emissive interiors
  // and lamps already track the time of day, so use identity values for them.
  const neutralLight = { daylightTint: { value: new T.Color(1, 1, 1) }, nightFill: { value: new T.Color(0, 0, 0) } };
  const gardenLight = { daylightTint, nightFill };
  function tintDaylight(finish) {
    const compile = finish.onBeforeCompile;
    const key = finish.customProgramCacheKey();
    finish.customProgramCacheKey = () => key + '/garden-light';
    finish.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      // Some finishes delegate their first pass to another garden material.
      if (shader.uniforms.daylightTint) return;
      Object.assign(shader.uniforms, finish === litInterior || finish === linen ? neutralLight : gardenLight);
      shader.fragmentShader = 'uniform vec3 daylightTint, nightFill;\n' + shader.fragmentShader.replace(
        '#include <opaque_fragment>', 'outgoingLight = outgoingLight * daylightTint + nightFill;\n#include <opaque_fragment>');
    };
  }
  function animateInWind(finish, displacement) {
    const compile = finish.onBeforeCompile;
    finish.onBeforeCompile = function (shader, renderer) {
      compile.call(this, shader, renderer);
      shader.uniforms.windTime = windTime;
      shader.uniforms.windStrength = windStrength;
      shader.vertexShader = 'uniform float windTime, windStrength;\n' + shader.vertexShader.replace(
        '#include <begin_vertex>', `#include <begin_vertex>\n if(windStrength>0.0){\n${displacement}\n}`);
    };
    finish.customProgramCacheKey = () => compile.toString() + displacement;
  }
  const woodMap = surface(T, 'wood');
  const stoneMap = surface(T, 'stone');
  await yieldBuild();
  const lawn = material('#a6b986', { map: grassMap, normalMap: grassNormal, normalScale: new T.Vector2(.45,.45) });
  const seasonalLitter = { value: .13 }, winterCover = {value:0};
  const pressedLeaves={value:createUpperDuff(T,randomSequence,leafMouldMap.anisotropy)};
  await yieldBuild();
  const canopyReceivers=new Set([lawn]);
  const canopyOpacity={value:1};
  function receiveCanopyLight(shader) {
    shader.uniforms.canopyOpacity=canopyOpacity;
    shader.vertexShader='attribute float canopyCover; varying float skyOcclusion;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n skyOcclusion=canopyCover;');
    shader.fragmentShader='uniform float canopyOpacity; varying float skyOcclusion;\n'+shader.fragmentShader.replace(
      '#include <lights_fragment_end>', `#include <lights_fragment_end>
        float shelter=skyOcclusion*canopyOpacity;
        reflectedLight.indirectDiffuse*=1.0+canopyOpacity*vec3(.16,.135,.11)-shelter*vec3(.46,.37,.45);
        reflectedLight.indirectSpecular*=1.0-.51*shelter;`);
  }
  lawn.onBeforeCompile = shader => {
    shader.uniforms.groundFibers={value:groundFibers};
    Object.assign(shader.uniforms, {terrainLoam:{value:mulchMap}, terrainIvy:{value:ivyFloor}, terrainDuff:{value:leafMouldMap}, pressedLeaves, seasonalLitter, winterCover});
    shader.vertexShader = 'attribute float ivyDistance, bankOpening; varying float distanceToIvy, openingAtBank; varying vec3 yardPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n yardPoint=position; distanceToIvy=ivyDistance; openingAtBank=bankOpening;');
    shader.fragmentShader = `varying float distanceToIvy, openingAtBank; varying vec3 yardPoint;
      uniform sampler2D terrainLoam, terrainIvy, terrainDuff, pressedLeaves;
      uniform sampler2D groundFibers;
      uniform float seasonalLitter, winterCover;
      float gardenNoise(vec2 p) {
        vec2 i=floor(p), f=fract(p);
        f=f*f*(3.0-2.0*f);
        // Evaluate shared corners identically on both sides of each tile.
        // Adding offsets after the dot product amplifies rounding into seams.
        vec4 x=i.x+vec4(0.,1.,0.,1.), y=i.y+vec4(0.,0.,1.,1.);
        vec4 n=fract(sin(x*127.1+y*311.7)*43758.5453);
        return mix(mix(n.x,n.y,f.x),mix(n.z,n.w,f.x),f.y);
      }
      `+shader.fragmentShader.replace('#include <map_fragment>', `
        vec2 garden=yardPoint.xz;
        float rolls=gardenNoise(garden*.67);
        float tufts=gardenNoise(garden*3.1+vec2(4.7,2.1));
        float marks=gardenNoise(garden*15.0);
        float slopeFacing=abs(dot(normalize(vNormal),viewMatrix[1].xyz));
        float rise=smoothstep(.435,.83,yardPoint.y+.055*(tufts-.5));
        float steepness=1.0-smoothstep(.55,.93,slopeFacing);
        float bankRise=smoothstep(.376,.59,yardPoint.y+.058*(tufts-.5));
        float canopyBrow=(1.0-smoothstep(1.59,1.97,yardPoint.y+.16*(rolls-.5)));
        float bedOpening=smoothstep(11.25,12.76,garden.x)*(1.0-smoothstep(15.10,16.79,garden.x));
        float baseOpening=openingAtBank*(1.0-smoothstep(11.25,12.37,garden.x))
          *smoothstep(-.36,-.10,distanceToIvy)*(1.0-smoothstep(.22,.71,distanceToIvy));
        float ivyEdge=bankRise*canopyBrow*(.89+.31*steepness)*(1.0-.78*bedOpening)
          *(1.0-.65*baseOpening);
        vec2 drift=vec2(rolls-.5,tufts-.5)*.065;
        vec2 yardUV=garden+drift;
        vec2 diagonal=mat2(.826,.563,-.563,.826)*yardUV;
        vec3 sod=texture2D(map,yardUV*.94).rgb;
        vec3 turf=mix(sod,texture2D(map,diagonal*1.41).rgb,.29+.30*tufts);
        turf*=.64+.41*rolls+.19*tufts;
        turf*=mix(vec3(1.19,.96,.91),vec3(.91,.88,.93),seasonalLitter);
        float erosion=length((garden-vec2(7.43,3.38))*vec2(.91,2.88))+.38*(tufts-.5)+.22*(marks-.5);
        float wear=(1.0-smoothstep(.20,1.29,erosion))*(.52+.46*tufts);
        vec3 straw=turf*vec3(1.42,.74,.71)+vec3(.032,.015,.003);
        turf=mix(turf,straw,wear*(1.0-winterCover*.79));
        vec2 hillUV=vec2(garden.x,.63*garden.y+yardPoint.y*.87)+drift;
        vec3 bark=texture2D(terrainLoam,hillUV*1.21).rgb;
        vec3 litter=mix(bark,texture2D(terrainLoam,mat2(.61,.79,-.79,.61)*hillUV*1.84).rgb,.36);
        float drySeason=smoothstep(.61,.92,seasonalLitter)*(1.0-winterCover);
        float leafStrewn=smoothstep(.27,.79,.43*rolls+.35*tufts+.22*marks);
        vec3 dryTurf=mix(turf*vec3(1.28,1.04,.91),vec3(.131,.091,.046)+litter*.49,.46+.47*leafStrewn);
        turf=mix(turf,dryTurf,drySeason*(.38+.54*smoothstep(3.21,4.52,garden.y)));
        vec2 ivyUV=hillUV*.76;
        vec3 leafBed=texture2D(terrainIvy,ivyUV).rgb;
        vec3 greenLoam=mix(vec3(.019,.028,.015),vec3(.050,.065,.028),.69*tufts+.31*rolls);
        vec3 groundUnderIvy=mix(leafBed,greenLoam,.10+.13*seasonalLitter);
        groundUnderIvy*=(.73+.27*rolls)*(.87+.16*tufts);
        vec3 loam=(vec3(.084,.062,.036)+.32*litter)*(.62+.43*rolls+.33*tufts);
        float footPatch=smoothstep(.42,.85,gardenNoise(garden*1.9+vec2(6.7,2.1)));
        float litterDrifts=smoothstep(.33,.86,.51*rolls+.35*tufts+.14*marks+seasonalLitter*.19);
        vec3 upperSoil=mix(loam,loam*vec3(1.24,1.09,.80),litterDrifts);
        vec3 bedGround=mix(upperSoil,groundUnderIvy,min(1.0,ivyEdge*(1.71-.48*footPatch)));
        float bankFootprint=(1.0-smoothstep(11.45,12.58,garden.x))
          *smoothstep(-.19,.06,distanceToIvy)*(1.0-smoothstep(1.40,1.63,distanceToIvy));
        if(bankFootprint>0.0) {
          float seam=sin(garden.x*2.7+1.6*distanceToIvy+.72*sin(garden.x*1.14-distanceToIvy*2.3));
          float gap=smoothstep(.55,.93,seam+.34*(tufts-.5)+.19*(marks-.5));
          vec3 roots=mix(loam,upperSoil,.53)*vec3(.83,.88,.79);
          bedGround=mix(bedGround,roots,bankFootprint*gap*(.34+.42*seasonalLitter));
        }
        float bedX=smoothstep(7.50,9.45,garden.x)*(1.0-smoothstep(17.19,17.42,garden.x));
        float nearBed=bedX*smoothstep(5.05,6.20,garden.y+.45*(rolls-.5)+.22*(tufts-.5))
          *(1.0-smoothstep(8.43,9.46,garden.y+.20*(rolls-.5)));
        vec2 duffUV=garden*.59;
        vec3 decomposing=texture2D(terrainDuff,duffUV+.12*(vec2(tufts,rolls)-.50)).rgb;
        float moss=smoothstep(.33,.79,.60*rolls+.40*tufts);
        vec3 mossySoil=mix(decomposing,decomposing*vec3(.69,1.03,.65),moss*(.71-.24*seasonalLitter));
        float duffAmount=nearBed*(.44+.48*seasonalLitter+.17*tufts);
        bedGround=mix(bedGround,mossySoil,clamp(duffAmount,0.0,1.0));
        float alongTreads=smoothstep(6.69,6.86,garden.x)*(1.0-smoothstep(7.94,8.08,garden.x));
        float grassEdge=garden.y-2.99;
        float scour=length((garden-vec2(7.10,3.12))*vec2(2.28,5.25));
        float brokenTurf=1.0-smoothstep(.54,1.30,scour+.44*(tufts-.5)+.28*(marks-.5));
        float bareLip=alongTreads*(1.0-smoothstep(.008,.065,abs(grassEdge)+.029*(marks-.5)));
        float exposedSoil=max(bareLip*.71,alongTreads*brokenTurf*(.69+.25*tufts))*(1.0-winterCover*.63);
        vec3 rootSoil=mix(loam,litter,.45)*vec3(1.05,.87,.79);
        turf=mix(turf,rootSoil,exposedSoil);
        vec3 groundColor=mix(turf,bedGround,max(rise,ivyEdge*.89));
        float hem=distanceToIvy+.16*(rolls-.5)+.28*(tufts-.5)+.065*(marks-.5);
        float contact=(1.0-smoothstep(11.25,12.37,garden.x))*smoothstep(-.23,-.09,hem)
          *(1.0-smoothstep(.15,.43,hem));
        vec3 thatch=mix(turf*.58,mix(groundUnderIvy,loam,.37),.43+.32*marks);
        groundColor=mix(groundColor,thatch,contact*(.68+.21*seasonalLitter)*(1.0-.52*winterCover));
        if(baseOpening>0.0) {
          float exposedRoot=smoothstep(.29,.80,.52*tufts+.31*rolls+.17*marks);
          vec3 sandyRoots=mix(loam,upperSoil,.66)*vec3(1.12,1.08,.94);
          vec3 fringe=mix(sandyRoots,turf*vec3(.85,.96,.80),.37+.54*exposedRoot);
          groundColor=mix(groundColor,fringe,.42*baseOpening);
        }
        if(garden.x<11.87 && garden.y<8.04 && distanceToIvy>.93 && distanceToIvy<2.64) {
          float shoulders=smoothstep(.93,1.49,distanceToIvy)*(1.0-smoothstep(2.07,2.64,distanceToIvy))
            *(1.0-smoothstep(10.75,11.87,garden.x))*(1.0-smoothstep(7.74,8.04,garden.y));
          float mossPatch=smoothstep(.25,.72,rolls*.48+tufts*.34+marks*.18);
          vec3 shadedSward=mix(leafBed*vec3(.75,.86,.66),sod*vec3(.86,.95,.73),mossPatch);
          groundColor=mix(groundColor,shadedSward,shoulders*(.27+.54*mossPatch)*(1.0-.76*drySeason)*(1.0-.69*winterCover));
        }
        if(garden.x>9.51 && garden.x<15.60 && garden.y>7.50 && garden.y<8.90) {
          float bankPath=7.74+clamp((16.75-garden.x)*.12,0.0,.99)+.045*cos(garden.x*.6)+.018*sin(garden.x*5.2);
          float seam=abs(garden.y-bankPath+.069*(tufts-.5));
          float edge=1.0-smoothstep(.115,.23+.081*tufts,seam);
          float ends=smoothstep(9.51,9.96,garden.x)*(1.0-smoothstep(15.27,15.60,garden.x));
          vec3 trodden=mix(loam,mossySoil,.26+.36*seasonalLitter)*(.62+.26*marks+.18*tufts);
          groundColor=mix(groundColor,trodden,(.69+.23*tufts)*edge*ends*(1.0-.65*winterCover));
        }
        float grassRelief=0.0,grassReliefWeight=0.0;
        if(garden.y<7.6) {
          vec2 stems=texture2D(groundFibers,garden*1.76+drift*.60).rg;
          vec2 blades=texture2D(groundFibers,diagonal*2.13).rg;
          float pile=mix(stems.r,blades.r,smoothstep(.35,.68,tufts));
          float clumps=gardenNoise(vec2(6.7*garden.x-2.0*garden.y,9.3*garden.y)+vec2(4.4,1.3));
          float patchwork=.44*rolls+.32*tufts+.24*clumps;
          float ribbon=length((garden-vec2(9.63,4.36+.24*(garden.x-9.63)))*vec2(.57,1.49));
          float dryIsland=1.0-smoothstep(.36,1.12,ribbon+.54*(clumps-.5)+.19*(marks-.5));
          float dryRim=(1.0-smoothstep(3.18,4.14,garden.y+.47*(clumps-.5)+.14*(marks-.5)))
            *smoothstep(6.51,7.06,garden.x)*(1.0-smoothstep(8.44,9.12,garden.x));
          float fade=smoothstep(.26,.64,.65*clumps+.35*marks);
          float thatch=clamp(.035+.14*patchwork+dryIsland*(.67+.27*fade)+dryRim*(.65+.28*fade)+.055*wear,0.0,1.0);
          vec3 grain=mix(sod,texture2D(map,diagonal*1.94).rgb,.37+.22*clumps);
          float fibers=smoothstep(.33,.63,pile);
          float strands=smoothstep(.48,.72,max(stems.r,blades.r));
          vec3 greenSward=mix(vec3(1.06,1.03,1.05),vec3(1.36,1.23,1.27),patchwork);
          vec3 autumnSward=mix(vec3(.76,.86,1.02),vec3(.99,1.04,1.23),patchwork);
          vec3 cutGrass=grain*mix(greenSward,autumnSward,drySeason);
          cutGrass*=mix(vec3(1.20,1.03,1.00),vec3(1.01,1.06,1.15),drySeason);
          cutGrass*=.43+.45*pile+.42*fibers+.20*fade+.19*strands;
          float lip=(1.0-smoothstep(3.28,3.54,garden.y+.18*(clumps-.5)))
            *smoothstep(6.34,6.70,garden.x)*(1.0-smoothstep(8.43,8.78,garden.x));
          float drySward=clamp(.73*thatch+.66*lip+dryIsland*(.27+.38*fade),0.0,1.0);
          vec3 parched=mix(vec3(.225,.135,.062),vec3(.68,.46,.25),.22+.53*strands+.25*fade);
          cutGrass=mix(cutGrass,parched,drySward*(1.0-.76*drySeason));
          vec3 wornSod=rootSoil*(.55+.47*pile+.43*marks);
          cutGrass=mix(cutGrass,wornSod,exposedSoil*(.86-.32*drySeason));
          float grassy=(1.0-smoothstep(.365,.54,yardPoint.y))*(1.0-smoothstep(5.1,5.48,garden.y));
          float runnerField=gardenNoise(vec2(garden.x*2.7+.61*sin(garden.y*3.4),garden.y*4.2));
          float edge=distanceToIvy+.30*(runnerField-.5)+.15*(tufts-.5)+.09*(marks-.5);
          float contact=smoothstep(-.47,-.085,edge)*(1.0-smoothstep(.10,.36,edge))
            *(1.0-smoothstep(11.25,12.5,garden.x));
          float sheltered=smoothstep(.22,.80,.52*runnerField+.33*clumps+.15*tufts);
          vec3 roots=mix(rootSoil*.79,cutGrass*vec3(.69,.77,.71),.35+.53*tufts);
          cutGrass=mix(cutGrass,roots,contact*(.42+.47*sheltered)*(1.0-.82*baseOpening));
          cutGrass=mix(cutGrass,mix(rootSoil*vec3(1.09,1.04,.91),cutGrass,.28+.61*fade),
            .61*baseOpening);
          float litterLight=smoothstep(4.45,5.78,garden.x)*(1.0-smoothstep(10.24,11.79,garden.x))
            *smoothstep(3.21,3.54,garden.y)*(1.0-smoothstep(5.11,5.72,garden.y));
          cutGrass*=mix(vec3(1),vec3(1.24,1.25,1.21),
            litterLight*drySeason*(.51+.49*clumps));
          float swardPatches=gardenNoise(vec2(2.43*garden.x+.97*garden.y,3.8*garden.y)+drift*4.3);
          float unevenTurf=smoothstep(.22,.80,.69*swardPatches+.31*clumps);
          vec3 variableGrass=mix(vec3(.82,.88,.84),vec3(1.26,1.26,1.14),unevenTurf);
          cutGrass*=mix(vec3(1),variableGrass,litterLight*(1.0-drySeason)*(1.0-winterCover));
          float treadLine=3.89+.14*sin(garden.x*1.21)+.085*cos(garden.x*3.1);
          float tread=1.0-smoothstep(.10,.40,abs(garden.y-treadLine)+.13*(clumps-.5));
          float leafTips=smoothstep(.31,.74,pile+.17*(clumps-.5));
          float rosette=unevenTurf*(1.0-.65*tread);
          cutGrass*=mix(vec3(.92,.93,.87),vec3(1.22,1.21,1.08),leafTips*(.76+.24*rosette));
          cutGrass=mix(cutGrass,mix(wornSod,parched,.35+.30*leafTips),tread*(.065+.115*(1.0-unevenTurf))*(1.0-.62*drySeason));
          grassReliefWeight=grassy*(1.0-winterCover*.55);
          grassRelief=grassReliefWeight*((pile-.44)*(.0029+.0019*rosette)+(marks-.5)*.00082+(clumps-.5)*.0019);
          groundColor=mix(groundColor,cutGrass,grassReliefWeight*.91);
        }
        float stairMargin=min(abs(garden.x-17.17),abs(garden.x-17.99));
        float apron=length((garden-vec2(17.53,4.14))*vec2(1.05,1.90));
        float feather=.25*(tufts-.5)+.095*(marks-.5);
        float stairSoil=max(1.0-smoothstep(.35,.91,apron+feather),
          (1.0-smoothstep(.14,.73,stairMargin+feather))*
          smoothstep(3.90,4.30,garden.y)*(1.0-smoothstep(6.53,7.52,garden.y)));
        vec3 packed=mix(vec3(.123,.092,.063)*(.40+1.26*marks),mossySoil,.39+.32*tufts);
        groundColor=mix(groundColor,packed,stairSoil*(.65+.30*drySeason));
        float trailCenter=17.58-.24*smoothstep(8.20,10.06,garden.y)+.068*sin(garden.y*4.85);
        float trailEdge=abs(garden.x-trailCenter)+.11*(tufts-.5)+.07*(marks-.5);
        float landingPath=(1.0-smoothstep(.14,.46,trailEdge))*smoothstep(7.55,7.68,garden.y)
          *(1.0-smoothstep(9.68,10.42,garden.y));
        vec3 wornEarth=mix(packed,vec3(.160,.130,.096)*(.64+.46*marks),.76);
        vec3 trailShoulder=mix(wornEarth,vec3(.083,.090,.042),smoothstep(.20,.35,trailEdge)*tufts*.75);
        float fringe=smoothstep(.21,.41,trailEdge)*(1.0-smoothstep(.48,.95,trailEdge))
          *smoothstep(7.61,7.80,garden.y)*(1.0-smoothstep(9.67,10.23,garden.y));
        vec3 fringeTurf=mix(vec3(.084,.106,.034),vec3(.172,.201,.068),.58*tufts+.42*marks);
        groundColor=mix(groundColor,fringeTurf,fringe*(.29+.40*tufts)*(1.0-.76*drySeason)*(1.0-winterCover));
        groundColor=mix(groundColor,trailShoulder,landingPath*(.92-.34*winterCover));
        float bankRelief=0.0;
        float bankCoverage=0.0;
        if(garden.x>10.9 && garden.x<18.13 && garden.y>4.26 && garden.y<10.33) {
          float front=4.60+.12*sin(garden.x*2.35)+.14*(tufts-.5);
          float extent=smoothstep(10.91,12.76,garden.x)*smoothstep(front-.23,front+.23,garden.y)
            *(1.0-smoothstep(7.43,8.07,garden.y))*(1.0-smoothstep(17.16,17.90,garden.x));
          float approach=smoothstep(15.43,16.79,garden.x)*smoothstep(6.52,7.36,garden.y)
            *(1.0-smoothstep(9.78,10.33,garden.y))*(1.0-.91*landingPath);
          float edgeTurn=7.40+clamp((16.75-garden.x)*.12,0.0,.99)+.045*cos(garden.x*.6)+.018*sin(garden.x*5.2);
          float timberEdge=abs(garden.y-edgeTurn-.34);
          float stoneShade=smoothstep(.12,.28,timberEdge+.07*(tufts-.5));
          float crown=smoothstep(7.05,7.56,garden.y)*(1.0-smoothstep(8.61,9.21,garden.y))
            *smoothstep(11.02,12.41,garden.x)*(1.0-smoothstep(16.74,17.09,garden.x));
          bankCoverage=max(max(extent*smoothstep(.43,.69,yardPoint.y),approach*.77),crown*stoneShade*.58);
          vec2 grade=vec2(garden.x,.75*garden.y+.66*yardPoint.y);
          vec2 warp=mat2(.84,.54,-.54,.84)*grade+drift*.64;
          float curl=.50+.24*sin(garden.x*3.23+garden.y*2.83)+.19*sin(garden.x*4.97-garden.y*3.61);
          float seed=gardenNoise(grade*vec2(8.67,10.8)+vec2(2.4,-5.7));
          float colonies=gardenNoise(vec2(grade.x*2.14+grade.y*1.46,grade.y*4.85)+drift*4.6);
          float seams=gardenNoise(warp*vec2(4.41,6.88));
          float carpets=smoothstep(.30,.73,.32*curl+.42*colonies+.15*seed+.11*tufts);
          vec3 foliage=texture2D(terrainIvy,warp*1.76).rgb;
          vec3 leaves=texture2D(terrainDuff,(grade+drift*.38)*1.46).rgb;
          vec2 fibers=texture2D(groundFibers,warp*2.27).rg;
          vec3 mineral=texture2D(terrainLoam,grade*2.17).rgb;
          float leafValue=dot(leaves,vec3(.29,.63,.08));
          float gold=smoothstep(.009,.051,leaves.r-leaves.g)*smoothstep(.043,.142,leaves.r);
          float fiber=smoothstep(.28,.64,.75*fibers.r+.25*seed);
          float dryLeaf=smoothstep(.032,.153,leafValue);
          vec3 earth=(vec3(.071,.043,.027)+mineral*.52)*(.63+.45*tufts+.18*marks);
          vec3 leafMould=vec3(.044,.026,.014)+leaves*vec3(2.64,2.13,1.67);
          leafMould+=gold*vec3(.111,.074,.047)+dryLeaf*vec3(.098,.073,.051)*drySeason;
          leafMould*=.68+.21*seed+.23*seams+.17*tufts;
          vec3 duff=mix(earth,leafMould,clamp(.24+.67*drySeason+.23*(1.0-carpets),0.0,1.0));
          vec3 groundIvy=(vec3(.021,.035,.018)+foliage*vec3(1.11,1.53,1.47))*(.62+.49*fiber+.19*marks);
          vec3 heath=mix(groundIvy,turf*vec3(.76,.94,.80),.33+.46*fiber);
          heath*=mix(vec3(1),vec3(1.12,1.03,.86),drySeason);
          float growth=(.14+.79*carpets)*(1.0-.57*drySeason)*(1.0-.61*winterCover)*(1.0-.65*stairSoil);
          float stalks=smoothstep(.36,.79,.64*seed+.36*fibers.g)*growth;
          vec3 roots=mix(heath,groundIvy,stalks*.43);
          vec3 pressed=texture2D(pressedLeaves,grade*.82+drift*.22).rgb;
          vec3 fragmented=texture2D(pressedLeaves,warp*1.13).rgb;
          vec3 compacted=mix(pressed,fragmented,.19+.22*colonies)*(.79+.33*tufts+.18*marks);
          vec3 planted=mix(mix(duff,compacted,.81),roots,growth*.82);
          float pocket=smoothstep(.42,.82,.61*colonies+.27*seams+.12*seed);
          planted*=mix(vec3(1),vec3(.67,.74,.69),pocket*(.45+.32*growth));
          float oldDuff=smoothstep(6.43,7.46,garden.y+.23*(tufts-.5))*smoothstep(.85,1.33,yardPoint.y);
          vec3 decay=mix(vec3(.77,.64,.65),vec3(.93,.90,.86),colonies);
          planted*=mix(vec3(1),decay,oldDuff*drySeason);
          groundColor=mix(groundColor,planted,bankCoverage);
          bankRelief=bankCoverage*((leafValue-.12)*.0065+(fibers.r-.43)*.0024+(seed-.5)*.0019);
        }
        float basinShade=smoothstep(12.51,13.50,garden.x)*(1.0-smoothstep(15.05,15.78,garden.x))
          *smoothstep(5.26,5.55,garden.y)*(1.0-smoothstep(5.93,6.51,garden.y));
        groundColor*=mix(vec3(1),vec3(.77,.70,.79),basinShade*drySeason);
        if(garden.y<4.64 && (garden.x<6.12 || garden.x>10.38)) {
          float pathRim=3.10+.066*sin(garden.x*2.35)+.12*sin(garden.x*6.37);
          float groundRim=garden.y-pathRim+.18*(tufts-.5)+.085*(marks-.5);
          float compact=1.0-smoothstep(.04,.40+.43*rolls,groundRim);
          float dampPatch=smoothstep(.26,.75,.49*rolls+.34*tufts+.17*marks);
          float openMargin=1.0-smoothstep(3.47,4.59,garden.y+.18*(marks-.5));
          float laneWet=compact*(.29+.65*dampPatch)*(1.0-.71*winterCover);
          vec3 compressed=(rootSoil*.62+decomposing*.38)*vec3(.79,.76,.62);
          groundColor=mix(groundColor,compressed,laneWet*.61);
          groundColor*=mix(vec3(1),vec3(.69,.78,.70),openMargin*(.16+.38*drySeason)*dampPatch);
          if(garden.x>=11.0 && garden.x<14.10 && garden.y>3.455) {
            vec2 toeDistance=max(abs(garden-vec2(12.50,4.15))-vec2(1.38,.47),vec2(0));
            float edgeShade=1.0-smoothstep(.018,.19,length(toeDistance)+.05*(tufts-.5));
            groundColor=mix(groundColor,compressed*.81,edgeShade*(.22+.35*dampPatch));
          }
        }
        if(drySeason>0.0 && garden.y>3.03 && garden.y<5.24 && garden.x<10.48 && yardPoint.y<.64) {
          float lowMeadow=smoothstep(3.03,3.54,garden.y)*(1.0-smoothstep(4.76,5.24,garden.y))
            *(1.0-smoothstep(9.20,10.48,garden.x))*(1.0-smoothstep(.41,.64,yardPoint.y));
          float meadowDamp=lowMeadow*drySeason*(.41+.56*smoothstep(.24,.76,.58*rolls+.27*tufts+.15*marks));
          groundColor*=mix(vec3(1),vec3(.53,.46,.41),meadowDamp);
        }
        float nursery=smoothstep(10.65,11.72,garden.x)*(1.0-smoothstep(16.85,17.42,garden.x))
          *smoothstep(7.43,7.88,garden.y)*(1.0-smoothstep(9.54,10.43,garden.y));
        if(nursery>0.0) {
          vec2 uv=mat2(.91,.42,-.42,.91)*garden+drift*.25;
          vec3 scales=texture2D(pressedLeaves,uv*1.49).rgb;
          vec3 crumbs=texture2D(terrainLoam,uv*2.85).rgb;
          float grain=gardenNoise(uv*39.0);
          float island=smoothstep(.33,.63,.40*tufts+.31*gardenNoise(uv*5.2)+.18*rolls+.11*grain);
          vec3 clay=(vec3(.044,.027,.016)+scales*.83+crumbs*.27)*(.66+.51*marks+.22*grain);
          vec3 moss=mix(vec3(.025,.049,.016),vec3(.113,.145,.041),.54*marks+.46*grain);
          groundColor=mix(groundColor,mix(clay,moss,island*(.85-.44*drySeason)),nursery*.92);
          bankRelief+=nursery*(.008*island+.0045*grain+.004*marks);
        }
        float forestMargin=smoothstep(9.90,11.02,garden.y+.22*(tufts-.5))
          *smoothstep(12.2,14.4,garden.x)*(1.0-smoothstep(20.1,21.,garden.y));
        if(forestMargin>0.) {
          vec2 floorUV=mat2(.91,.42,-.42,.91)*garden;
          vec3 fragments=texture2D(terrainDuff,floorUV*1.25+vec2(.11*rolls,.18*tufts)).rgb;
          vec3 compost=texture2D(terrainLoam,floorUV*.89+vec2(.25*tufts,.16*rolls)).rgb;
          float moisture=smoothstep(.22,.74,.57*rolls+.43*tufts);
          vec3 bed=(vec3(.039,.032,.024)+compost*.41+fragments*vec3(1.34,1.21,.95))
            *mix(vec3(1),vec3(.70,.77,.71),moisture);
          groundColor=mix(groundColor,bed,forestMargin*.94);
          bankRelief+=forestMargin*.008*dot(fragments,vec3(.28,.61,.11));
        }
        float backMeadow=smoothstep(8.42,9.12,garden.y+.37*(tufts-.5))
          *(1.0-smoothstep(8.65,10.38,garden.x))
          *(1.0-smoothstep(11.9,13.4,garden.y));
        if(backMeadow>0.) {
          float path=abs(garden.y-9.78-.24*sin(garden.x*.71)-.24*(rolls-.5));
          float verge=smoothstep(.22,.58,path);
          vec3 looseGrass=turf*vec3(.69,.77,.56)+vec3(.019,.017,.007);
          float uneven=smoothstep(.18,.76,.53*rolls+.35*tufts+.12*marks);
          groundColor=mix(groundColor,mix(loam,looseGrass,.32+.68*uneven),backMeadow*verge*.96);
        }
        float woodedVerge=smoothstep(10.73,12.9,garden.y+.52*(tufts-.5))
          *smoothstep(-8.8,-5.7,garden.x)*(1.0-smoothstep(23.6,26.8,garden.x));
        if(woodedVerge>0.) {
          float cover=smoothstep(.33,.75,.49*rolls+.34*tufts+.17*marks);
          vec3 leafMould=vec3(.035,.025,.014)+decomposing*vec3(1.46,1.26,.98);
          vec3 coarseTurf=turf*vec3(.57,.72,.52);
          groundColor=mix(groundColor,mix(leafMould,coarseTurf,cover*(.94-.39*drySeason)),woodedVerge);
        }
        float frost=smoothstep(.49,.82,.47*rolls+.28*tufts+.25*marks);
        groundColor=mix(groundColor,vec3(.77,.82,.84),winterCover*frost*(1.0-.65*steepness));
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.87,.86,.78),rise*.82)*groundColor;
        float terrainRelief=rise*(.0045*marks+.0041*dot(litter,vec3(.22,.68,.10)));
        terrainRelief+=grassRelief+bankRelief;`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        normal=normalize(mix(normal,nonPerturbedNormal,rise*.55));
        if(grassReliefWeight>0.0) normal=normalize(mix(normal,nonPerturbedNormal,grassReliefWeight*.72));
        vec3 terrainDX=dFdx(-vViewPosition), terrainDY=dFdy(-vViewPosition);
        vec3 terrainRX=cross(terrainDY,normal), terrainRY=cross(normal,terrainDX);
        float terrainDet=dot(terrainDX,terrainRX);
        vec3 terrainGradient=sign(terrainDet)*(dFdx(terrainRelief)*terrainRX+dFdy(terrainRelief)*terrainRY);
        normal=normalize(max(abs(terrainDet),1e-8)*normal-terrainGradient);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float openLawn=(1.0-smoothstep(7.68,8.55,garden.x))*smoothstep(4.11,4.66,garden.y)
          *(1.0-smoothstep(5.26,5.74,garden.y))*(1.0-smoothstep(.42,.64,yardPoint.y));
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.47,.37,.22)*openLawn
          *(1.0-drySeason)*(1.0-winterCover);
        float bankFill=smoothstep(14.45,16.8,garden.x)*smoothstep(4.29,5.27,garden.y)
          *(1.0-smoothstep(7.68,8.36,garden.y))*smoothstep(.41,.78,yardPoint.y);
        reflectedLight.indirectDiffuse*=1.0+bankFill*(.14+.16*drySeason);
        float stairSky=smoothstep(14.20,16.18,garden.x)*(1.0-smoothstep(16.96,17.13,garden.x))
          *smoothstep(4.44,5.08,garden.y)*(1.0-smoothstep(7.23,7.89,garden.y));
        vec3 brightness=vec3(.2126,.7152,.0722);
        float direct=dot(reflectedLight.directDiffuse,brightness)/max(.001,dot(diffuseColor.rgb,brightness));
        float indirect=1.0-smoothstep(.05,.24,direct);
        float bankBounce=stairSky*bankCoverage*indirect*(.115+.77*drySeason);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.87,.91,1.05)*bankBounce;
        float slopeShelter=bankCoverage*drySeason*smoothstep(.86,1.63,yardPoint.y);
        reflectedLight.indirectDiffuse*=mix(vec3(1),vec3(.81,.83,.88),slopeShelter);`);
    receiveCanopyLight(shader);
  };
  const soil = material('#b4ab96', { map: mulchMap, normalMap: mulchNormal, normalScale: new T.Vector2(.74,.74) });
  const gravel = material('#e0d9ca', {map:aggregateMap, normalMap:aggregateNormal, normalScale:new T.Vector2(.81,.81), roughness:.94});
  // These are per-material uniforms so the same projection program works
  // at different scales. Derived finishes still supply their own shader key.
  function physicalSurfaceUV(finish, repeat, wallHeight=false) {
    finish.onBeforeCompile=shader=>{
      shader.uniforms.surfaceRepeat={value:repeat};
      shader.uniforms.useWallHeight={value:wallHeight};
      shader.vertexShader='uniform float surfaceRepeat; uniform bool useWallHeight;\n'+shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
        vec3 surfacePoint=position;
        #ifdef USE_INSTANCING
          surfacePoint=(instanceMatrix*vec4(position,1.0)).xyz;
        #endif
        vec2 faceUV=abs(normal.y)>.5 ? surfacePoint.xz : vec2(abs(normal.x)>.5?surfacePoint.z:surfacePoint.x,surfacePoint.y);
        faceUV*=surfaceRepeat;
        if(useWallHeight && abs(normal.y)<.5) faceUV.y=clamp(position.y+.5,.006,.994);
        vMapUv=faceUV;
        #ifdef USE_NORMALMAP
          vNormalMapUv=faceUV;
        #endif`);
    };
  }
  physicalSurfaceUV(soil,1.45);
  const plinth=material('#e2d9d4',{map:renderMap,roughness:.95});
  physicalSurfaceUV(plinth,.98,true);
  const mapPlinth=plinth.onBeforeCompile;
  plinth.onBeforeCompile=shader=>{
    mapPlinth(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float stipple=sin(vMapUv.x*37.1+vMapUv.y*29.6)*sin(vMapUv.x*19.7-vMapUv.y*41.3);
      float stain=sin(vMapUv.x*12.7+.83*sin(vMapUv.x*24.9));
      float toeDamp=(1.0-smoothstep(.019,.37,vMapUv.y+.068*stain))*(.63+.16*stipple);
      float edgeWeep=smoothstep(.77,1.0,vMapUv.y)*(.24+.20*stain+.09*stipple);
      float wallFacing=1.0-abs(dot(normalize(vNormal),viewMatrix[1].xyz));
      diffuseColor.rgb*=1.0-wallFacing*(.24*toeDamp+.28*edgeWeep);
    `);
  };
  const wood = material('#a08a70', { map: boardMap, normalMap: boardNormal, normalScale: new T.Vector2(.47,.47) });
  const deckMoisture={value:0};
  const terraceAfternoon={value:false};
  const gazeboDaylight={value:.36};
  const gazeboYaw=.060, eaveY=1.96;
  const gazeboCos=Math.cos(gazeboYaw), gazeboSin=Math.sin(gazeboYaw);
  const canopyCorner=[10.62,.65], canopyWidth=3.51, canopyDepth=2.35;
  const openCanopyLight=`
    uniform float gazeboDaylight;
    float canopyDaylight(vec2 point) {
      vec2 fromCorner=point-vec2(${canopyCorner.join(',')});
      vec2 across=vec2(${gazeboCos.toFixed(7)},${(-gazeboSin).toFixed(7)});
      vec2 inward=vec2(${(-gazeboSin).toFixed(7)},${(-gazeboCos).toFixed(7)});
      float x=dot(fromCorner,across), depth=dot(fromCorner,inward);
      float west=max(0.0,${canopyWidth}+x);
      float floorMask=smoothstep(-${canopyWidth+.39},-${canopyWidth-.17},x)*(1.0-smoothstep(-.07,.23,x))
        *smoothstep(-.37,.16,depth)*(1.0-smoothstep(${canopyDepth-.15},${canopyDepth+.26},depth));
      depth=max(depth,0.0);
      float daylight=1.0/(1.0+.46*depth+.87*depth*depth);
      float reflected=.46/(1.0+.66*west*west);
      return gazeboDaylight*floorMask*(daylight+reflected);
    }
  `;
  const weatheredDeck = material('#d8c2aa', {
    map:deckMap, normalMap:deckNormal, normalScale:new T.Vector2(.175,.175), roughness:.84,
  });
  weatheredDeck.onBeforeCompile=shader=>{
    shader.uniforms.deckMoisture=deckMoisture;
    shader.uniforms.lamplight=lamplight;
    Object.assign(shader.uniforms,{skylightMap:{value:skylightMap},terraceAfternoon,gazeboDaylight});
    shader.vertexShader=`
      varying vec3 deckPoint;
      #ifdef TERRACE_PLANKS
        attribute vec4 boardLayout;
        varying vec4 deckBoard;
      #endif
    `+shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
      deckPoint=position;
      #ifdef TERRACE_PLANKS
        deckBoard=boardLayout;
      #endif
    `);
    shader.fragmentShader=`
      varying vec3 deckPoint;
      uniform float deckMoisture, lamplight;
      uniform sampler2D skylightMap;
      uniform bool terraceAfternoon;
      ${openCanopyLight}
      #ifdef TERRACE_PLANKS
        varying vec4 deckBoard;
        float timberHash(vec2 p) {
          vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float timberNoise(vec2 p) {
          vec2 i=floor(p),f=fract(p);
          f=f*f*(3.0-2.0*f);
          return mix(mix(timberHash(i),timberHash(i+vec2(1,0)),f.x),
                     mix(timberHash(i+vec2(0,1)),timberHash(i+1.0),f.x),f.y);
        }
      #endif
    `+shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec2 deck=deckPoint.xz;
      float sweep=sin(2.16*deck.x+1.6*deck.y)+.54*cos(4.10*deck.x-1.10*deck.y);
      float streak=sin(deck.x*5.2+deck.y*11.7)+.40*cos(deck.x*13.4-deck.y*19.1);
      float discoloration=smoothstep(.22,1.3,sweep+.31*streak);
      float dripLine=1.0-smoothstep(.008,.20,abs(deck.y-2.155+.045*sin(deck.x*14.1)));
      float ends=smoothstep(9.2,10.64,deck.x);
      float weather=max(discoloration*.50, max(dripLine*.61, ends*.37));
      diffuseColor.rgb*=mix(vec3(1.0),vec3(.48,.44,.33),weather);
      diffuseColor.rgb*=1.02+.075*sin(deck.x*3.5+deck.y*.8);
      float damp=deckMoisture*(.44+.36*smoothstep(-.40,1.14,sweep+.56*streak)+.16*dripLine);
      #ifdef TERRACE_PLANKS
        vec2 local=vec2(deck.x-deckBoard.x,deck.y-deckBoard.z);
        float seed=deckBoard.w;
        float endDistance=max(0.0,min(local.x,deckBoard.y-deck.x));
        float seam=max(0.0,.068-abs(local.y));
        float grainX=local.x+seed*3.19;
        vec2 fibres=vec2(grainX*4.1,local.y*389.0+seed*57.0);
        float grain=timberNoise(fibres);
        float stain=timberNoise(vec2(grainX*1.72,local.y*24.0+seed*49.0));
        float pore=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722));
        float poreLine=dot(texture2D(map,vec2(vMapUv.x*.68+seed*.64,vMapUv.y*2.7+.17)).rgb,
                           vec3(.2126,.7152,.0722));
        float exposure=1.0-smoothstep(.057,.34,abs(deck.x-6.02+local.y*.3));
        float endDamp=(1.0-smoothstep(.009,.17+.18*stain,endDistance))*(.36+.64*grain);
        float jointDamp=(1.0-smoothstep(.002,.016+.015*stain,seam))*(.34+.66*stain);
        float darkPatches=smoothstep(.56,.89,.54*stain+.46*pore)*(.39+.61*grain);
        float weathered=(.31+.69*stain)*(.67+.33*grain);
        float colour=.85+.27*seed+.24*(stain-.52);
        vec3 heart=mix(vec3(.149,.098,.058),vec3(.205,.153,.102),seed)*colour;
        heart*=.67+1.11*pore+.35*poreLine;
        vec3 oxidised=vec3(.204,.167,.119)*(.53+.56*grain+.51*poreLine);
        vec3 woodFace=mix(heart,oxidised,.29*weathered+.25*exposure);
        float lane=1.0-smoothstep(.22,1.22,abs(deck.x-7.44+.25*deck.y));
        float polish=lane*smoothstep(.35,.68,.57*grain+.43*poreLine);
        woodFace=mix(woodFace,vec3(.228,.186,.134)*(.77+.47*pore),.20*polish);
        float grime=clamp(.24*endDamp+.17*jointDamp+.22*darkPatches+.31*weather,0.0,.7);
        woodFace*=mix(vec3(1.0),vec3(.32,.33,.31),grime);
        float wornGrain=clamp(.53*grain+.47*poreLine,0.0,1.0);
        woodFace*=mix(vec3(1.0),vec3(1.16,1.06,.92)+.14*(wornGrain-.38),deckMoisture);
        float eaveDrip=1.0-smoothstep(.043,.39,abs(deck.y-.65+.058*sin(deck.x*4.8)+.11*(stain-.5)));
        float wetWood=deckMoisture*smoothstep(.32,.72,.56*stain+.18*grain+.27*eaveDrip);
        wetWood*=.77+.23*poreLine;
        woodFace*=mix(vec3(1),vec3(.58,.52,.45),wetWood);
        diffuseColor.rgb=mix(woodFace,diffuseColor.rgb,.24);
        float groove=local.y*218.0+.14*(stain-.5);
        float resolved=1.0-smoothstep(.18,.58,fwidth(groove));
        float flute=resolved*pow(.5+.5*cos(6.2832*groove),5.0);
        diffuseColor.rgb*=1.0-flute*(.11+.10*grain);
        diffuseColor.rgb*=1.0-(1.0-smoothstep(.0012,.0042,seam))*.16;
        float stepContact=smoothstep(6.68,6.73,deck.x)*(1.0-smoothstep(8.02,8.07,deck.x))
          *smoothstep(2.13,2.191,deck.y+.015*(stain-.5));
        diffuseColor.rgb*=mix(vec3(1),vec3(.52,.44,.33),stepContact*(.50+.32*grain));
        float exposedFibres=smoothstep(.22,.62,poreLine);
        float railGrime=exp(-6.1*abs(deck.x-6.64+.054*sin(deck.y*8.6)));
        float rainReach=smoothstep(-.40,1.34,deck.y+.43*(stain-.5));
        float firstGrain=timberNoise(vec2(grainX*.94,local.y*13.0+seed*69.0));
        float wetPatch=smoothstep(.39,.73,.60*firstGrain+.20*grain+.12*stain+.23*eaveDrip);
        float wetEdge=deckMoisture*(.16+.38*rainReach+.22*railGrime+.24*eaveDrip);
        float oxidation=railGrime*(.12+.26*exposedFibres)+wetEdge*wetPatch*.59;
        float oldPlank=clamp(.83+.30*seed+.34*(firstGrain-.48),.71,1.25);
        diffuseColor.rgb*=oldPlank*mix(vec3(1),vec3(.43,.37,.27),oxidation);
        diffuseColor.rgb+=deckMoisture*wetPatch*exposedFibres*vec3(.022,.016,.010);
        float soak=(.33*endDamp+.26*jointDamp+.24*darkPatches)*deckMoisture;
        damp=max(damp*.58,soak);
        diffuseColor.rgb+=deckMoisture*vec3(.044,.036,.027)*(.64+poreLine+.42*polish);
      #elif !defined(USE_INSTANCING)
        float board=floor((deck.y+1.65)/.143);
        vec2 grainUV=vec2(vMapUv.x*.68+board*.127, vMapUv.y*2.7+.17);
        float fibre=dot(texture2D(map,grainUV).rgb,vec3(.2126,.7152,.0722));
        float woodTone=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722));
        float patina=.97+.10*sin(12.37*board+4.8*floor(vMapUv.y*12.0));
        float lane=1.0-smoothstep(.22,1.30,abs(deck.x-7.44+.25*deck.y));
        float scuff=lane*smoothstep(.20,.41,fibre+.07*streak);
        vec3 face=vec3(.131,.091,.058)*patina*(.65+1.15*woodTone+.55*fibre);
        vec3 wornFace=mix(face,vec3(.216,.171,.115),.45*scuff)*mix(vec3(1.0),vec3(.69,.66,.57),weather);
        diffuseColor.rgb=mix(wornFace,diffuseColor.rgb,.30);
        float fluting=deck.y*156.0;
        float resolved=1.0-smoothstep(.22,.62,fwidth(fluting));
        diffuseColor.rgb*=1.0-.12*resolved*pow(.5+.5*cos(6.2832*fluting),4.0);
        diffuseColor.rgb+=deckMoisture*vec3(.048,.038,.029)*(.64+fibre+scuff);
      #endif
      diffuseColor.rgb*=mix(vec3(1.0),vec3(.93,.88,.79),damp);`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
      roughnessFactor*=1.0-.28*damp;
      #ifdef TERRACE_PLANKS
        roughnessFactor=clamp(roughnessFactor+.12*(grain-.5)-.20*polish-.12*soak-.64*wetWood,.24,.96);
      #endif
      `)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
      #ifdef TERRACE_PLANKS
        float grainDepth=(grain-.5)*.00014+flute*.00019;
        vec3 tangentX=dFdx(-vViewPosition),tangentY=dFdy(-vViewPosition);
        vec3 normalX=cross(tangentY,normal),normalY=cross(normal,tangentX);
        float scale=dot(tangentX,normalX);
        vec3 grainGradient=sign(scale)*(dFdx(grainDepth)*normalX+dFdy(grainDepth)*normalY);
        normal=normalize(max(abs(scale),1e-8)*normal-grainGradient);
      #endif
      `)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      #ifndef USE_INSTANCING
        vec2 deckUV=clamp((deck-vec2(5.2,-1.65))/vec2(5.45,3.85),0.0,1.0);
        vec3 lightField=texture2D(skylightMap,vec2(deckUV.x,(1.0+144.0*deckUV.y)/292.0)).rgb;
        float sky=lightField.r, contact=lightField.g, lawnLight=lightField.b;
        vec3 luma=vec3(.2126,.7152,.0722);
        float direct=dot(reflectedLight.directDiffuse,luma)/max(.001,dot(diffuseColor.rgb,luma));
        float shaded=1.0-smoothstep(.04,.24,direct);
        float indirectWeight=max(shaded,deckMoisture*.88);
        float broadShade=mix(1.0,clamp(.14+.94*sky+.13*lawnLight,.21,1.12),indirectWeight);
        float contactShade=mix(1.0,pow(contact,1.35),.28+.57*indirectWeight);
        vec3 bounced=mix(vec3(1.28,1.16,.94),vec3(1.03,1.02,1.01),lawnLight);
        float rainExposure=smoothstep(.33,.88,lawnLight);
        vec2 postSpace=deck-vec2(8.80,-.42);
        vec2 canopyOffset=vec2(dot(postSpace,vec2(.9982,-.0600)),dot(postSpace,vec2(.0600,.9982)));
        float beneath=(1.0-smoothstep(1.43,1.94,abs(canopyOffset.x)))
          *(1.0-smoothstep(.65,1.34,abs(canopyOffset.y)));
        float sheltered=beneath*(1.0-.65*lawnLight);
        broadShade*=1.0-.34*sheltered;
        contactShade*=1.0-.12*sheltered*(1.0-contact);
        float diffuseAbsorption=1.0-.33*deckMoisture*rainExposure;
        reflectedLight.indirectDiffuse*=mix(.48,.91,deckMoisture)*broadShade*contactShade
          *diffuseAbsorption*mix(vec3(1.0),bounced,deckMoisture*.86);
        #ifdef TERRACE_PLANKS
          float shadeLight=canopyDaylight(deck)*(.60+.40*lawnLight)*(.34+.66*contact)*shaded;
          reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(1.04,.89,.73)*shadeLight;
        #endif
        reflectedLight.indirectSpecular*=mix(.75,.90,deckMoisture)*mix(.36,1.0,sky)*contact;
        #ifdef TERRACE_PLANKS
          reflectedLight.indirectSpecular*=1.0+1.6*wetWood*lawnLight;
          if(terraceAfternoon) {
            reflectedLight.directDiffuse*=.73;
            reflectedLight.indirectDiffuse*=.74;
            reflectedLight.directSpecular*=.83;
            reflectedLight.indirectSpecular*=.83;
          }
        #endif
        reflectedLight.directDiffuse*=mix(1.13,.97,deckMoisture)*(1.0-.27*sheltered);
      #endif
      `)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
      #ifdef TERRACE_PLANKS
        vec2 toDoor=(deck-vec2(8.35,-1.62))*vec2(.78,.54);
        float pool=1.0/(1.0+dot(toDoor,toDoor));
        gl_FragColor.rgb+=lamplight*diffuseColor.rgb*vec3(1.61,.85,.39)*pool*pool*contact;
      #endif`);
  };
  const terraceDeck=weatheredDeck.clone();
  terraceDeck.defines={...terraceDeck.defines,TERRACE_PLANKS:1};
  terraceDeck.onBeforeCompile=weatheredDeck.onBeforeCompile;
  const paving = material('#e8e4d8', {map:pavingMap, roughness:.93});
  const terraceStone = paving.clone();
  terraceStone.bumpMap=pavingMap;
  terraceStone.bumpScale=.0011;
  terraceStone.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{terraceAfternoon,terraceAggregate:{value:stairGrit}});
    shader.vertexShader='varying vec3 terracePoint; varying vec2 stoneFace; varying float stepHeight;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>',`#include <begin_vertex>
      terracePoint=(instanceMatrix*vec4(position,1.0)).xyz;
      stoneFace=vec2(terracePoint.x+.83*terracePoint.z*abs(normal.x),terracePoint.y);
      stepHeight=position.y;`);
    shader.fragmentShader=`varying vec3 terracePoint;
      varying vec2 stoneFace;
      varying float stepHeight;
      uniform bool terraceAfternoon;
      uniform sampler2D terraceAggregate;
      const vec2 toAfternoonSun=vec2(-1.23,.48);
      float capCoverage(vec3 point, float height, float front, float back) {
        float rise=height-point.y;
        vec2 onCap=point.xz+rise*toAfternoonSun;
        float climbToSide=max(0.0,(point.x-6.707)/-toAfternoonSun.x);
        float atSide=point.z+climbToSide*toAfternoonSun.y;
        float edge=min(6.707-onCap.x,min(onCap.y-front,back-atSide));
        float penumbra=max(.0014+rise*.003,fwidth(edge)*.55);
        return smoothstep(-penumbra,penumbra,edge);
      }
    `+shader.fragmentShader.replace(
      '#include <map_fragment>', `#include <map_fragment>
      float tread=smoothstep(.663,.671,vMapUv.y);
      vec2 surface=mix(stoneFace,terracePoint.xz,tread);
      vec2 aggregateUV=mat2(.91,.42,-.42,.91)*surface*1.98;
      vec4 aggregate=texture2D(terraceAggregate,aggregateUV);
      float mineral=dot(aggregate.rgb,vec3(.25,.62,.13));
      float grains=smoothstep(.18,.50,aggregate.a);
      float pore=sampledDiffuseColor.g;
      float fleck=smoothstep(.33,.72,texture2D(terraceAggregate,aggregateUV*1.63+vec2(.17,.61)).a);
      float stoneTexture=(.60+1.34*mineral+.15*grains)*(1.0+.57*(pore-.54))*(.87+.28*fleck);
      float scalePattern=sin(surface.x*43.1+3.1*sin(surface.y*27.4))*.54
        +sin(surface.x*103.7-surface.y*76.2)*.19;
      float runoff=sin(surface.x*20.8+1.9*sin(surface.y*7.9))*.54+.24*scalePattern;
      float course=(terracePoint.y-stepHeight-.046)/.13;
      float lower=1.0-step(.5,course);
      float upper=step(1.5,course);
      float fromBase=stepHeight+.046;
      float damp=(1.0-smoothstep(-.01,.066,fromBase+.012*runoff))*(.71+.28*scalePattern);
      float toe=(1.0-smoothstep(.003,.035+.016*runoff+.016*grains,fromBase))*lower;
      float joint=1.0-smoothstep(.002,.009+.003*scalePattern,abs(terracePoint.x-7.375));
      float shadeLine=1.0-smoothstep(.002,.011+.003*runoff,fromBase);
      vec3 faceTone=mix(vec3(1.65,1.51,1.41),vec3(1.98,1.77,1.66),upper);
      vec3 riser=vec3(1.29,1.21,1.11)*mix(faceTone,vec3(1.061,1.029,.964),lower);
      float pores=smoothstep(.29,.80,.62*grains+.30*fleck-.19*mineral);
      float upwardStain=1.0-smoothstep(.009,.058+.035*runoff+.022*pores,fromBase);
      float darkGrains=max(toe*.31,upwardStain*lower*(.16+.84*pores));
      riser*=mix(vec3(1),vec3(.62,.54,.42),damp*(.31+.25*lower));
      riser*=mix(vec3(1),vec3(.41,.34,.26),darkGrains*(.49+.43*pores));
      riser*=1.0-.12*shadeLine*(1.0-lower);
      vec3 cap=vec3(1.52,1.29,.825);
      vec2 chip=terracePoint.xz-vec2(7.997,2.25);
      float inclusion=1.0-smoothstep(.0025,.010,length(chip*vec2(.72,1.6))+(pore-.54)*.008);
      cap*=1.0-.57*inclusion;
      float matte=1.0-.28*smoothstep(.57,.84,pores)*(.26+.74*lower*(1.0-tread));
      diffuseColor.rgb*=mix(riser,cap,tread)*stoneTexture*matte*(1.0-.21*joint*(.72+.28*grains));`)
      .replace('#include <normal_fragment_maps>', `#include <normal_fragment_maps>
        float depthVariation=.00044*(mineral-.40)+.00031*(fleck-.5);
        vec3 dx=dFdx(-vViewPosition), dy=dFdy(-vViewPosition);
        vec3 perpendicularX=cross(dy,normal), perpendicularY=cross(normal,dx);
        float determinant=dot(dx,perpendicularX);
        vec3 relief=sign(determinant)*(dFdx(depthVariation)*perpendicularX+dFdy(depthVariation)*perpendicularY);
        normal=normalize(max(abs(determinant),1e-8)*normal-relief);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      if(terraceAfternoon) {
        float low=capCoverage(terracePoint,.443,-1.45,2.65);
        float back=capCoverage(terracePoint,.583,2.585,2.817);
        float shade=max(low,back);
        for(int i=1;i<=2;i++) {
          float rise=.13*float(i+1)-terracePoint.y;
          float toNosing=2.2+.26*float(i)-terracePoint.z;
          float edge=rise*.082-toNosing;
          float softness=max(.002,fwidth(edge)*.55);
          if(toNosing>.001 && rise>.001)
            shade=max(shade,smoothstep(-softness,softness,edge));
        }
        float upward=smoothstep(.078,.084,stepHeight);
        float skyOpening=(1.0-smoothstep(2.21,2.46,terracePoint.z));
        vec3 sky=mix(vec3(.49,.53,.80),vec3(.50,.56,.94),skyOpening);
        float directLoss=shade*mix(.19,1.0,upward);
        reflectedLight.directDiffuse*=(1.0-directLoss)*mix(vec3(1),vec3(1.14,1.075,1.03)+vec3(.08,.046,.008)*(lower+upper),upward);
        reflectedLight.directSpecular*=1.0-directLoss;
        reflectedLight.indirectDiffuse*=mix(vec3(1.0),sky,shade*upward);
      }`);
  };
  const zinc = material('#c6c9ca', {map:pavingMap, roughness:.52, metalness:.26, envMapIntensity:.50});
  zinc.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      #ifdef USE_INSTANCING
        vec3 capSize=vec3(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz),length(instanceMatrix[2].xyz));
        float span=abs(normal.x)>.5 ? capSize.z : capSize.x;
        float depth=abs(normal.y)>.5 ? capSize.z : capSize.y;
        vMapUv.x=(uv.x-.012)/.976*span/.92+dot(instanceMatrix[3].xz,vec2(.73,.41));
        vMapUv.y=1.0-(.50+((1.0-uv.y)*6.0-.50)*clamp(depth/.27,.055,.92))/6.0;
      #endif`);
  };
  const {pinnateMap,palmateMap,roseMask,twigMap,roseSpray,squashBlades,gardenBlooms,corollaFaces,
    botanicalForms,thickets,curls,woodlandMap,woodlandSpray}=createGardenFlora(T);
  const corolla = material('#ffffff', {side:T.DoubleSide, vertexColors:true, roughness:.74});
  const concrete = material('#c7bcaa', { map: stoneMap });
  const metal = material('#778080', { roughness:.49, metalness:.53, envMapIntensity:.54 });
  const charcoal = material('#464b50', { roughness: .92, side: T.DoubleSide });
  const awningMap=clothMap.clone();
  awningMap.repeat.set(.994,.492);
  awningMap.offset.set(.003,.505);
  const curtainMap=clothMap.clone();
  curtainMap.repeat.set(.994,.492);
  curtainMap.offset.set(.003,.003);
  const canopySkyFill={value:.54};
  const canopyCloth = material('#7f828e',{map:awningMap,roughness:.96,side:T.DoubleSide,envMapIntensity:.35,vertexColors:true});
  canopyCloth.onBeforeCompile=shader=>{
    shader.uniforms.canopySkyFill=canopySkyFill;
    shader.vertexShader='varying vec2 clothPanel;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n clothPanel=uv;');
    shader.fragmentShader='uniform float canopySkyFill; varying vec2 clothPanel;\n'+shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float seam=clothPanel.y-.996+.005*sin(clothPanel.x*3.14159);
        float filterWidth=max(.0012,fwidth(seam));
        float welt=1.0-smoothstep(.0012,.0012+filterWidth,abs(seam));
        float lip=1.0-smoothstep(.0012,.0012+filterWidth,abs(seam-.004));
        float hip=min(clothPanel.x,1.0-clothPanel.x);
        float binding=1.0-smoothstep(.001,.002+fwidth(hip),hip);
        float turnLine=.105*smoothstep(.0,.20,hip)+.009*sin(clothPanel.x*11.);
        float turn=clothPanel.y-turnLine;
        float turnWidth=max(.011,fwidth(turn));
        float hem=1.0-smoothstep(-turnWidth,turnWidth,turn);
        float hemLip=1.0-smoothstep(.0,turnWidth,abs(turn));
        diffuseColor.rgb*=1.0-.115*welt+.065*lip-.081*binding-.104*hem+.033*hemLip;
        float rainRib=sin(clothPanel.x*37.0+1.5*sin(clothPanel.y*5.7));
        float wear=smoothstep(.08,.88,clothPanel.y+.12*cos(clothPanel.x*8.6));
        diffuseColor.rgb*=mix(vec3(.94,.93,.91),vec3(1.09,1.08,1.04),wear+.11*rainRib);
      `)
      .replace('#include <opaque_fragment>', `
        float nap=pow(1.0-abs(dot(normal,normalize(vViewPosition))),2.1);
        vec3 weft=dFdx(vViewPosition)*dFdy(clothPanel.y)-dFdy(vViewPosition)*dFdx(clothPanel.y);
        float crossWeave=abs(dot(weft,normalize(vViewPosition)))/max(length(weft),1e-8);
        float face=1.0-smoothstep(.15,.80,crossWeave);
        vec3 clothNormal=inverseTransformDirection(normal,viewMatrix);
        float sky=smoothstep(-.42,.65,clothNormal.y);
        vec3 grazing=vec3(.17,.18,.20)*nap;
        outgoingLight*=(vec3(.79,.77,.76)+grazing)*mix(.36,1.0,sky)*mix(.96,1.06,face);
        float roofSky=smoothstep(.58,.78,clothNormal.y);
        vec3 skyCloth=diffuseColor.rgb*vec3(1.54,1.46,1.32);
        outgoingLight=mix(outgoingLight,skyCloth,canopySkyFill*roofSky);
        vec3 toEye=inverseTransformDirection(normalize(vViewPosition),viewMatrix);
        float lowView=1.0-smoothstep(-.075,.115,toEye.y);
        float grazingSheen=lowView*roofSky*canopySkyFill;
        outgoingLight*=vec3(1.0)+grazingSheen*vec3(.69,.85,.98);
        #include <opaque_fragment>`);
  };
  const drapes = material('#4f5057',{map:curtainMap,roughness:1,side:T.DoubleSide,envMapIntensity:.15,vertexColors:true});
  drapes.onBeforeCompile=shader=>{
    shader.uniforms.skylightMap={value:skylightMap};
    shader.vertexShader='varying vec3 curtainPoint; varying vec2 curtainPanel;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n curtainPoint=(modelMatrix*vec4(position,1.0)).xyz; curtainPanel=uv;');
    shader.fragmentShader='varying vec3 curtainPoint; varying vec2 curtainPanel; uniform sampler2D skylightMap;\n'+shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float panelEdge=min(curtainPanel.x,1.0-curtainPanel.x);
        float piping=1.0-smoothstep(.002,.012+fwidth(panelEdge),abs(panelEdge-.017));
        float hem=1.0-smoothstep(.002,.012+fwidth(curtainPanel.y),abs(curtainPanel.y-.021));
        float skirt=1.0-smoothstep(.06,.38,curtainPoint.y);
        float dust=.45+.21*sin(53.8*curtainPanel.x+4.4*curtainPanel.y)
          *cos(39.1*curtainPanel.y-2.0*curtainPanel.x);
        diffuseColor.rgb*=1.0+(piping*.077+hem*.080)*skirt;
        diffuseColor.rgb*=mix(vec3(1),vec3(.78,.76,.72),dust*skirt*.28);
      `).replace(
      '#include <lights_fragment_end>', `#include <lights_fragment_end>
        float openSide=smoothstep(-1.48,.57,curtainPoint.z);
        float clearance=smoothstep(.018,.39,curtainPoint.y);
        float floorBounce=mix(.63,1.03,clearance);
        vec3 surfaceFacing=inverseTransformDirection(normal,viewMatrix);
        float facesSky=.76+.23*smoothstep(-.46,.82,surfaceFacing.z);
        vec2 deckUV=clamp((curtainPoint.xz-vec2(5.2,-1.65))/vec2(5.45,3.85),0.0,1.0);
        vec2 floorShade=texture2D(skylightMap,vec2(deckUV.x,(1.0+144.0*deckUV.y)/292.0)).gb;
        float contact=mix(.66+.34*floorShade.x,1.0,clearance);
        reflectedLight.indirectDiffuse*=mix(.49,.97,openSide)*floorBounce*facesSky*contact;
        reflectedLight.indirectSpecular*=mix(.11,.29,openSide)*floorBounce;
        reflectedLight.directSpecular*=.024;
        reflectedLight.directDiffuse*=mix(.34,.48,openSide)*contact;
        vec3 floorFill=mix(vec3(.86,.78,.70),vec3(.90,.92,.95),floorShade.y);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*floorFill*mix(.035,.117,openSide)*floorBounce*contact;`);
  };
  const plaster = material('#e2d9c8', { map: plasterMap, normalMap: plasterNormal, normalScale: new T.Vector2(.46,.46) });
  const revealFinish = material('#d2c7af',{map:plasterMap});
  plasterMap.repeat.set(3,3);
  plasterNormal.repeat.copy(plasterMap.repeat);
  const windowGlass = material('#63706a',{
    transparent:true,opacity:.78,depthWrite:false,forceSinglePass:true,
    side:T.DoubleSide,roughness:.093,metalness:.59,envMap:windowReflection,envMapIntensity:2.08,
  });
  const doorPane=windowGlass.clone();
  doorPane.color.set('#737b7f');
  doorPane.opacity=.86;
  doorPane.roughness=.107;
  doorPane.onBeforeCompile=shader=>{
    shader.uniforms.patioReflection={value:patioReflection};
    shader.uniforms.lamplight=lamplight;
    shader.vertexShader='varying vec3 patioPoint;\n'+shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\n patioPoint=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;');
    shader.fragmentShader='varying vec3 patioPoint; uniform sampler2D patioReflection; uniform float lamplight;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        vec3 ray=reflect(normalize(patioPoint-cameraPosition),inverseTransformDirection(normal,viewMatrix));
        // Reproject to the open side of the gazebo, 3.2 m in front of the baked viewpoint.
        vec2 opening=patioPoint.xy+ray.xy*(1.68-patioPoint.z)/max(.08,ray.z);
        vec2 lookup=vec2(.5)+vec2(-1.,1.)*(opening-vec2(8.35,1.25))/6.4;
        vec2 edge=min(lookup,1.0-lookup);
        float coverage=smoothstep(.0,.08,min(edge.x,edge.y))*smoothstep(.06,.22,ray.z);
        vec2 warp=vec2(sin(patioPoint.y*5.7+.3),cos(patioPoint.x*5.3))*.0014;
        vec3 courtyard=texture2D(patioReflection,clamp(lookup+warp,.004,.996)).rgb;
        courtyard/=max(vec3(.12),1.0-courtyard);
        float uncoveredPane=smoothstep(8.30,8.38,patioPoint.x);
        float fresnel=pow(1.0-abs(dot(normal,normalize(vViewPosition))),4.0);
        float lowerPane=smoothstep(.14,1.24,patioPoint.y);
        float sideInset=min(abs(patioPoint.x-8.35),abs(abs(patioPoint.x-8.35)-.90));
        float edgeShade=mix(.58,1.0,smoothstep(.014,.10,sideInset));
        diffuseColor.a*=(.61+.09*lowerPane+.21*fresnel)*(1.-.53*lamplight);`)
      .replace('#include <opaque_fragment>', `
        vec3 glass=outgoingLight*.031+vec3(.003,.004,.006)*mix(.80,1.0,lowerPane);
        courtyard=mix(vec3(dot(courtyard,vec3(.2126,.7152,.0722))),courtyard,.52);
        float reflectedSky=mix(.43,1.17,lowerPane)*edgeShade;
        glass+=courtyard*(.029+.28*uncoveredPane+.26*fresnel)*coverage*reflectedSky;
        outgoingLight=mix(outgoingLight*.24,glass,.92);
        #include <opaque_fragment>`);
  };
  const reflectedGarden=document.createElement('canvas');
  reflectedGarden.width=640;
  reflectedGarden.height=320;
  const grove=reflectedGarden.getContext('2d');
  const sky=grove.createLinearGradient(0,0,0,320);
  sky.addColorStop(0,'#a4adb3');
  sky.addColorStop(.58,'#bfc4bf');
  sky.addColorStop(.71,'#65705e');
  sky.addColorStop(1,'#3b4033');
  grove.fillStyle=sky;
  grove.fillRect(0,0,640,320);
  const canopyRandom=randomSequence(859);
  function reflectedBough(x,y,length,angle,depth) {
    const bend=(canopyRandom()-.5)*.24;
    const ex=x+length*Math.sin(angle+bend), ey=y-length*Math.cos(angle+bend);
    grove.beginPath();
    grove.moveTo(x,y);
    grove.quadraticCurveTo(x+length*.53*Math.sin(angle),y-length*.53*Math.cos(angle),ex,ey);
    grove.lineWidth=Math.max(.5,length*.052);
    grove.stroke();
    if(depth===0) return;
    reflectedBough(ex,ey,length*(.63+.13*canopyRandom()),angle+.18+.48*canopyRandom(),depth-1);
    reflectedBough(ex,ey,length*(.62+.15*canopyRandom()),angle-.18-.52*canopyRandom(),depth-1);
  }
  for(let tree=0;tree<25;tree++) {
    const x=(tree+.45)*640/25, base=226+canopyRandom()*24;
    const tall=20+canopyRandom()*52;
    grove.strokeStyle=['#35413b','#485046','#535c50'][tree%3];
    reflectedBough(x,base,tall,(canopyRandom()-.5)*.4,6);
  }
  const courtyardReflection=new T.CanvasTexture(reflectedGarden);
  courtyardReflection.wrapS=T.RepeatWrapping;
  courtyardReflection.colorSpace=T.SRGBColorSpace;
  windowGlass.color.set('#59605a');
  windowGlass.opacity=.62;
  windowGlass.fog=false;
  windowGlass.metalness=.22;
  windowGlass.roughness=.15;
  windowGlass.onBeforeCompile=shader=>{
    shader.uniforms.courtyardReflection={value:courtyardReflection};
    shader.vertexShader='varying vec3 paneWorld; varying float paneTone;\n'+shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\n paneWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz; paneTone=instanceColor.r;');
    shader.fragmentShader='uniform sampler2D courtyardReflection;\n varying vec3 paneWorld; varying float paneTone;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        float facing=abs(dot(normal,normalize(vViewPosition)));
        float glancing=pow(1.0-facing,3.0);
        vec3 viewRay=normalize(paneWorld-cameraPosition);
        vec3 reflectedRay=reflect(viewRay,inverseTransformDirection(normal,viewMatrix));
        vec3 yard=paneWorld+reflectedRay*min(26.0,max(0.0,12.0-paneWorld.z)/max(.18,reflectedRay.z));
        vec3 trees=texture2D(courtyardReflection,vec2(yard.x/29.0,clamp((yard.y+2.0)/15.0,.02,.98))).rgb;
        diffuseColor.a*=.47+.40*glancing;`)
      .replace('#include <opaque_fragment>', `
        outgoingLight=outgoingLight*.056+trees*(.025+.15*paneTone+.20*glancing);
        #include <opaque_fragment>`);
  };
  const facadeGlass=windowGlass.clone();
  facadeGlass.opacity=1;
  facadeGlass.onBeforeCompile=shader=>{
    shader.uniforms.courtyardReflection={value:courtyardReflection};
    shader.vertexShader='varying vec3 paneWorld; varying float paneTone; varying vec2 sashUv;\n'+shader.vertexShader.replace(
      '#include <project_vertex>', '#include <project_vertex>\n paneWorld=(modelMatrix*instanceMatrix*vec4(transformed,1.)).xyz; paneTone=instanceColor.r; sashUv=uv;');
    shader.fragmentShader='uniform sampler2D courtyardReflection; varying vec3 paneWorld; varying float paneTone; varying vec2 sashUv;\n'+shader.fragmentShader
      .replace('#include <opaque_fragment>', `
        vec3 viewRay=normalize(paneWorld-cameraPosition);
        vec3 reflectedRay=reflect(viewRay,inverseTransformDirection(normal,viewMatrix));
        float grazing=pow(1.-abs(dot(normal,normalize(vViewPosition))),4.);
        vec2 lateral=reflectedRay.xz;
        vec2 local=paneWorld.xz-vec2(6.,0.);
        float b=dot(local,lateral), a=max(dot(lateral,lateral),.001);
        float distanceToYard=(-b+sqrt(max(0.,b*b+a*(225.-dot(local,local)))))/a;
        vec3 hit=paneWorld+reflectedRay*min(distanceToYard,60.);
        vec2 uv=vec2(atan(hit.x-6.,hit.z)/6.28318+.5,clamp((hit.y+2.)/15.,.02,.98));
        vec3 outside=texture2D(courtyardReflection,uv,.35).rgb;
        float sky=smoothstep(.35,.91,uv.y);
        outside=mix(outside,vec3(.11,.15,.17)+sky*vec3(.23,.27,.30),.22);
        float head=smoothstep(.70,1.,sashUv.y);
        float jamb=1.-smoothstep(.0,.105,min(sashUv.x,1.-sashUv.x));
        float skyAccess=1.-.63*head-.19*jamb;
        float reflectance=(.055+.065*sky+.40*grazing)*skyAccess;
        float transmission=mix(.53,.86,paneTone)*skyAccess*(1.-reflectance);
        diffuseColor.a=1.-transmission;
        outgoingLight=(outside*reflectance*mix(.68,1.08,paneTone)+outgoingLight*.006)/diffuseColor.a;
        #include <opaque_fragment>`);
  };
  const verticalPane=new T.PlaneGeometry(1,1);
  const glazingFrame=material('#555d57',{roughness:.56,metalness:.39});
  const windowRubber=material('#333733',{roughness:.84});
  const windowDark=material('#151a19',{roughness:.97,envMapIntensity:.13});
  const windowVeil=material('#777c76',{map:curtainMap,roughness:.98,envMapIntensity:.19,vertexColors:true});
  windowVeil.onBeforeCompile=shader=>{
    shader.uniforms.lamplight=lamplight;
    shader.vertexShader='attribute float curtainLight; varying float windowLight;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n windowLight=curtainLight;');
    shader.fragmentShader='uniform float lamplight; varying float windowLight;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.directDiffuse*=.073;
      reflectedLight.indirectDiffuse*=.58;`)
      .replace('#include <opaque_fragment>', `#include <opaque_fragment>
        gl_FragColor.rgb+=vec3(2.06,.87,.27)*windowLight*lamplight;`);
  };
  const insideCloth={position:[],uv:[],color:[],index:[],light:[]};
  const deepInterior=material('#101312',{roughness:1,envMapIntensity:.07,fog:false});
  const litInterior=deepInterior.clone();
  const casement=material('#373933',{roughness:.66,metalness:.13,envMapIntensity:.27,fog:false});

  const windowTrim=material('#e2d9c9',{map:plasterMap,roughness:.93});
  const siding=material('#904c3d',{map:plasterMap,roughness:.91,envMapIntensity:.34});
  const ceramic = material('#b26e50', { roughness: .62 });
  const linen = material('#d1bd9c');
  const leaf = material('#ffffff', { side: T.DoubleSide });
  const ivyLeaf = material('#a8b7a3', { map: ivyMap, normalMap: ivyNormal, alphaTest: .48,
    roughness: .78, side: T.DoubleSide, envMapIntensity: .27, normalScale: new T.Vector2(.57,.57) });
  const petal = material('#ffffff', { side: T.DoubleSide });
  const twig = material('#695844', { map: woodMap });
  await yieldBuild();
  const boxGeo = new T.BoxGeometry();
  function swatchBox(topRow, sideRow) {
    const geometry=boxGeo.clone();
    const {uv, normal}=geometry.attributes;
    for (let i=0;i<uv.count;i++) {
      const row=normal.getY(i)>.9 ? topRow : sideRow;
      uv.setXY(i,.012+uv.getX(i)*.976,1-(row+.984-uv.getY(i)*.968)/6);
    }
    return geometry;
  }
  const foldedCap=swatchBox(0,0);
  function wornTread(size,topRow,edgeRound) {
    const geometry=new T.BoxGeometry(1,1,1,3,3,3);
    const {position,normal,uv}=geometry.attributes;
    for(let i=0;i<position.count;i++) {
      const coords=[position.getX(i),position.getY(i),position.getZ(i)];
      const inset=coords.map((v,axis)=>Math.sign(v)*(size[axis]*.5-edgeRound));
      const corner=coords.map(v=>Math.abs(v)>.49?Math.sign(v):0);
      const length=Math.hypot(...corner);
      const wallFace=Math.abs(normal.getX(i))>.9;
      const horizontal=Math.abs(normal.getY(i))>.9;
      const row=normal.getY(i)>.49?topRow:2;
      const extentX=size[wallFace?2:0];
      const extentY=size[horizontal?2:1];
      const direction=corner.map(v=>v/length);
      position.setXYZ(i,...inset.map((v,axis)=>v+direction[axis]*edgeRound));
      normal.setXYZ(i,...direction);
      const bevelUV=(value,extent)=>{
        const edge=edgeRound/extent;
        if(value<.1 ||value>.9) return value;
        return value<.5?edge:1-edge;
      };
      const u=bevelUV(uv.getX(i),extentX);
      const v=bevelUV(uv.getY(i),extentY);
      uv.setXY(i,.010+u*.980,1-(row+.986-v*.972)/6);
    }
    return geometry;
  }
  const terraceStep=wornTread([.671,.168,.261],1,.0034);
  function sideStairSurface(stair,rise,base) {
    const vertices=[], texcoords=[], locals=[], indices=[];
    const wear=randomSequence(487831);
    const half=(stair.right-stair.left)*.5, center=stair.left+half;
    for(let i=0;i<stair.count;i++) {
      const top=base+(i+1)*rise, front=stair.start+i*stair.tread;
      const left=-half+.004*(wear()-.5), right=half+.005*(wear()-.5);
      const leftRim=.029+.014*wear(), rightRim=.027+.012*wear();
      const joint=(wear()-.5)*.021, lip=.036+.013*wear();
      const spall=(wear()-.5)*.73, spallWidth=.022+.053*wear();
      const leftCorner=.005+.017*wear(), rightCorner=.005+.014*wear();
      const xs=[left,left+leftRim,joint-.0017,joint+.0017,right-rightRim,right];
      for(let j=1;j<=23;j++) xs.push(left+(right-left)*(j+(wear()-.5)*.40)/24);
      xs.sort((a,b)=>a-b);
      const sections=xs.map(x=>{
        const chip=Math.max(0,1-Math.abs(x-spall)/spallWidth)*.013+wear()**3*.004;
        const chippedEnd=leftCorner*Math.max(0,1-(x-left)/.051)+rightCorner*Math.max(0,1-(right-x)/.043);
        const face=.001+wear()*.0015+chippedEnd*.61;
        return {x, face, chip:chip+chippedEnd*.32,
          nose:face+.004+chip+chippedEnd*.34, lip:lip+.0025*(wear()-.5),
          rear:stair.tread-.010};
      });
      function strip(a,b,low,high,kind) {
        const first=texcoords.length/2;
        for(const [section,point] of [[a,low],[a,high],[b,high],[b,low]]) {
          const [y,z]=point(section);
          vertices.push(center+section.x,top+y,front+z);
          texcoords.push(i,kind);
          locals.push(section.x,y,z);
        }
        indices.push(first,first+1,first+2,first,first+2,first+3);
      }
      for(let j=0;j<sections.length-1;j++) {
        const a=sections[j], b=sections[j+1], mid=(a.x+b.x)*.5;
        const panel=mid>left+leftRim && mid<right-rightRim && Math.abs(mid-joint)>.0017;
        const seam=Math.abs(mid-joint)<=.0017;
        const sill=s=>[-.21,s.face], face=s=>[-.004-s.chip*.83,s.face];
        const nose=s=>[0,s.nose], lipEnd=s=>[0,s.lip];
        const panelFront=s=>[panel||seam?-.002:0,s.lip+.0012];
        const panelBack=s=>[panel||seam?-.002:0,s.rear];
        const back=s=>[0,stair.tread+.001];
        strip(a,b,sill,face,0);
        strip(a,b,face,nose,1);
        strip(a,b,nose,lipEnd,1);
        strip(a,b,lipEnd,panelFront,1);
        strip(a,b,panelFront,panelBack,seam?3:panel?2:1);
        strip(a,b,panelBack,back,1);
      }
      for(const [section,sign] of [[sections[0],-1],[sections.at(-1),1]]) {
        const points=[[-.21,section.face],[-.004-section.chip*.83,section.face],[0,section.nose],[0,stair.tread+.001],[-.21,stair.tread+.001]];
        if(sign>0) points.reverse();
        const first=texcoords.length/2;
        for(const [y,z] of points) {
          vertices.push(center+section.x,top+y,front+z);
          texcoords.push(i,0); locals.push(section.x,y,z);
        }
        for(let j=1;j<points.length-1;j++) indices.push(first,first+j+1,first+j);
      }
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(texcoords,2));
    geometry.setAttribute('pourLocal',new T.Float32BufferAttribute(locals,3));
    geometry.setIndex(indices);
    geometry.computeVertexNormals();
    const normals=geometry.attributes.normal;
    for(let v=0;v<normals.count;v++) {
      if(texcoords[v*2+1]===0 && normals.getZ(v)<-.7) normals.setXYZ(v,0,0,-1);
    }
    const concrete=material('#ffffff',{map:stairGrit,bumpMap:stairGrit,bumpScale:.0036,roughness:.98,envMapIntensity:.35});
    concrete.onBeforeCompile=shader=>{
      shader.uniforms.seasonalLitter=seasonalLitter;
      shader.vertexShader='attribute vec3 pourLocal; varying vec3 localCast; varying float surfaceKind; varying float pourId;\n'+shader.vertexShader
        .replace('#include <uv_vertex>',`#include <uv_vertex>
          localCast=pourLocal;
          surfaceKind=uv.y;
          pourId=uv.x;
          vec2 offset=fract(vec2(.4237,.7381)*pourId+vec2(.31,.17)*step(0.0,pourLocal.x)*step(1.5,surfaceKind));
          vMapUv=(surfaceKind>.5 ? position.xz*1.34 : vec2(position.x+.61*position.z,position.y)*2.65)+offset;
          vBumpMapUv=vMapUv;`);
      shader.fragmentShader=`varying vec3 localCast; varying float surfaceKind; varying float pourId;
        uniform float seasonalLitter;
        float castHash(vec2 p) {
          vec3 q=fract(p.xyx*vec3(.1031,.1030,.0973));
          q+=dot(q,q.yzx+33.33);
          return fract((q.x+q.y)*q.z);
        }
        float castNoise(vec2 p) {
          vec2 i=floor(p),f=fract(p);
          f=f*f*(3.0-2.0*f);
          return mix(mix(castHash(i),castHash(i+vec2(1,0)),f.x),
                     mix(castHash(i+vec2(0,1)),castHash(i+1.0),f.x),f.y);
        }
      `+shader.fragmentShader
        .replace('#include <map_fragment>',`
          vec4 grit=texture2D(map,vMapUv);
          vec2 seed=vec2(5.71,3.83)*pourId;
          vec2 facePoint=vec2(localCast.x,localCast.y);
          float broad=castNoise(seed+facePoint*vec2(6.5,10.0));
          float speck=dot(grit.rgb,vec3(.25,.62,.13));
          float stone=smoothstep(.14,.43,grit.a);
          float variegation=castNoise(seed+localCast.xz*vec2(10.0,12.0));
          float side=localCast.x<0.0?-1.0:1.0;
          float pocket=castHash(vec2(pourId+4.0,side));
          float edge=1.0-smoothstep(.01,.08+.17*pocket,.41-abs(localCast.x));
          float stained=edge*(.24+.76*pocket)*(.60+.40*variegation);
          if(surfaceKind<.5) {
            float blot=castNoise(seed+facePoint*vec2(16.0,23.0));
            float tracks=castNoise(seed+vec2(localCast.x*64.0+1.6*blot,localCast.y*12.0));
            float toe=1.0-smoothstep(-.144,-.118+.064*broad+.029*stained,localCast.y);
            float weep=smoothstep(.35,.76,.53*tracks+.47*blot)*smoothstep(.42,.80,broad);
            float rind=castNoise(seed+facePoint*vec2(83.0,69.0));
            float body=(.25+.068*broad+.055*blot)*(.64+.92*speck+.21*rind);
            float pores=(1.0-smoothstep(.13,.25,speck))*smoothstep(.42,.72,rind);
            vec3 paste=body*vec3(1.025,1.012,.975);
            float damp=stained*(1.0-smoothstep(-.120,-.025+.055*broad,localCast.y));
            float dripX=(castHash(seed+4.0)-.5)*.75;
            float dripDepth=.026+.095*castHash(seed+2.0);
            float run=(1.0-smoothstep(.004,.023+.013*broad,abs(localCast.x-dripX+.006*(blot-.5))))
              *smoothstep(-dripDepth-.015,-dripDepth+.020,localCast.y);
            float runoffBands=castNoise(seed+vec2(localCast.x*19.0+.27*blot,localCast.y*3.4));
            float lowFace=1.0-smoothstep(-.137,-.017+.017*tracks,localCast.y);
            float mineral=(.19+.81*smoothstep(.22,.80,runoffBands))*lowFace;
            float baseJoint=1.0-smoothstep(-.145,-.113+.014*blot+.018*stained,localCast.y);
            float dirtyJoint=baseJoint*(.46+.35*tracks+.13*seasonalLitter);
            float verticalGrain=castNoise(seed+vec2(localCast.x*115.0+blot,localCast.y*9.0));
            float splash=smoothstep(.22,.74,.39*tracks+.35*verticalGrain+.26*broad)
              *(1.0-smoothstep(-.140,-.068+.046*blot,localCast.y));
            paste*=mix(vec3(1),vec3(.69,.73,.60),splash);
            paste*=1.0-.21*weep-.23*pores-.14*stained-.27*damp-.15*run;
            paste*=mix(vec3(1),vec3(.58,.60,.47),mineral*(.54+.12*seasonalLitter));
            diffuseColor.rgb=paste*mix(vec3(1),vec3(.39,.36,.28),max(dirtyJoint,toe*(.36+.56*blot)));
          } else if(surfaceKind<1.5) {
            float paste=(.34+.095*variegation)*(.71+.79*speck);
            diffuseColor.rgb=paste*vec3(1.028,1.008,.946)*(1.0-.23*stained);
          } else if(surfaceKind<2.5) {
            float jointSoil=1.0-smoothstep(.002,.018+.054*variegation+.105*stained,.315-localCast.z);
            vec3 binder=vec3(.140,.131,.114)*(.64+.76*variegation);
            vec3 chips=grit.rgb*(.83+.46*smoothstep(.21,.56,speck));
            float panelTone=.93+.14*castHash(vec2(pourId+4.0,side));
            diffuseColor.rgb=mix(binder,chips,stone)*panelTone;
            diffuseColor.rgb*=1.0-(.17+.28*seasonalLitter)*jointSoil-.22*stained;
          } else {
            diffuseColor.rgb=vec3(.080,.067,.051)*(.68+.70*variegation);
          }`)
        .replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
          if(surfaceKind<.5) {
            vec3 fill=reflectedLight.indirectDiffuse;
            float neutral=dot(fill,vec3(.2126,.7152,.0722));
            reflectedLight.indirectDiffuse=1.89*mix(fill,neutral*vec3(1.025,1.01,.984),.68);
          }`);
      receiveCanopyLight(shader);
    };
    canopyReceivers.add(concrete);
    const mesh=new T.Mesh(geometry,concrete);
    mesh.castShadow=mesh.receiveShadow=true;
    scene.add(mesh);
  }
  const ellipsoid = new T.SphereGeometry(1, 12, 8);
  const foliageGeo = new T.SphereGeometry(1, 7, 4);
  const leafGeo = new T.BufferGeometry();
  leafGeo.setAttribute('position', new T.Float32BufferAttribute([
    -1,0,0, -.26,0,-.7, .07,.38,0, -.26,0,-.7, .54,0,-.59, .07,.38,0,
    .54,0,-.59, 1,0,0, .07,.38,0, 1,0,0, .51,0,.62, .07,.38,0,
    .51,0,.62, -.29,0,.65, .07,.38,0, -.29,0,.65, -1,0,0, .07,.38,0,
  ], 3));
  leafGeo.computeVertexNormals();
  const ivyLeaves = Array.from({length:9},(_,i)=>{
    const form=new T.PlaneGeometry(2,2,3,2);
    form.rotateX(-Math.PI/2);
    const {position,uv}=form.attributes;
    for(let n=0;n<position.count;n++) {
      const x=position.getX(n), z=position.getZ(n);
      position.setY(n,.29*(1-z*z)-.22*x*x+.14*x*z);
      uv.setXY(n,(i%3+uv.getX(n))/3,(2-Math.floor(i/3)+uv.getY(n))/3);
    }
    form.computeVertexNormals();
    return form;
  });
  const round = new T.CylinderGeometry(1, 1, 1, 10);
  const smoothRound = new T.CylinderGeometry(1, 1, 1, 32);
  const blade = new T.BufferGeometry();
  blade.setAttribute('position', new T.Float32BufferAttribute([
    -.45, 0, 0, .45, 0, 0, .27, .61, .10, -.45, 0, 0, .27, .61, .10, -.23, .62, .08,
    -.23, .62, .08, .27, .61, .10, .46, 1, .34,
  ], 3));
  blade.computeVertexNormals();
  const tuftPoints=[];
  const tuftShape=randomSequence(35179);
  for(let k=0;k<12;k++) {
    const a=tuftShape()*3.92-.46;
    const length=1.36+tuftShape()*4.25,w=.082+.145*tuftShape(),h=.30+.63*tuftShape();
    const c=Math.cos(a),q=Math.sin(a), x=(tuftShape()-.5)*7.0,z=(tuftShape()-.5)*5.3;
    const point=(reach,height,side)=>[x+c*reach-q*side,height,z+q*reach+c*side];
    const left=point(0,0,-w),right=point(0,0,w);
    const end=point(length,h*(.50+.41*tuftShape()),w*.76);
    if(k%4===0){
      const outer=point(length*.43,h*.88,w*.71),inner=point(length*.43,h*.88,-w*.68);
      tuftPoints.push(...left,...right,...outer,...left,...outer,...inner,...inner,...outer,...end);
    }else{
      tuftPoints.push(...left,...right,...end);
    }
  }
  const shortGrass=new T.BufferGeometry();
  shortGrass.setAttribute('position',new T.Float32BufferAttribute(tuftPoints,3));
  shortGrass.computeVertexNormals();
  const lawnBlades=[], lawnIndices=[];
  const lawnBladeShape=randomSequence(1383769);
  for(let i=0;i<6;i++) {
    const bearing=i*2.39996+.48*lawnBladeShape();
    const c=Math.cos(bearing), s=Math.sin(bearing);
    const x=(lawnBladeShape()-.5)*4.5, z=(lawnBladeShape()-.5)*3.7;
    const length=1.3+3.1*lawnBladeShape();
    const height=.42+.59*lawnBladeShape(), width=.077+.17*lawnBladeShape();
    const tipTwist=(lawnBladeShape()-.5)*.44;
    const point=(reach,y,offset)=>[x+c*reach-s*offset,y,z+s*reach+c*offset];
    const left=point(0,0,-width),right=point(0,0,width);
    const kneeLeft=point(length*.40,height*.83,-width*.79);
    const kneeRight=point(length*.40,height*.86,width*.88);
    const tip=point(length,height*(.57+.43*lawnBladeShape()),tipTwist);
    const index=lawnBlades.length/3;
    lawnBlades.push(...left,...right,...kneeLeft,...kneeRight,...tip);
    lawnIndices.push(index,index+1,index+2,index+1,index+3,index+2,index+2,index+3,index+4);
  }
  const lawnTuft=new T.BufferGeometry();
  lawnTuft.setAttribute('position',new T.Float32BufferAttribute(lawnBlades,3));
  lawnTuft.setIndex(lawnIndices);
  lawnTuft.computeVertexNormals();
  const grassBlade=material('#ced7a5',{side:T.DoubleSide,roughness:.96,envMapIntensity:.32});
  grassBlade.onBeforeCompile=shader=>{
    shader.vertexShader='varying float grassHeight;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n grassHeight=position.y;');
    shader.fragmentShader='varying float grassHeight;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
      float emergence=smoothstep(.04,.77,grassHeight);
      diffuseColor.rgb*=mix(vec3(.71,.74,.54),vec3(1.18,1.17,.97),emergence);`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse*=1.62;
        reflectedLight.directDiffuse*=.78;`);
  };
  const lawnShoot=grassBlade.clone();
  lawnShoot.color.set('#c8d09d');
  lawnShoot.onBeforeCompile=grassBlade.onBeforeCompile;
  await yieldBuild();
  const bins = new Map();
  const transform = new T.Object3D();
  const tint = new T.Color();
  const white = new T.Color('#ffffff');
  const up = new T.Vector3(0, 1, 0);
  const axis = new T.Vector3();
  const seasonal = new Map();
  function weatherLowerEdges(finish,strength) {
    finish.onBeforeCompile=shader=>{
      shader.uniforms.gardenWeather={value:strength};
      shader.vertexShader='varying vec3 gardenSurface;\n'+shader.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vec4 pointOnSurface=vec4(transformed,1.0);
        #ifdef USE_INSTANCING
          pointOnSurface=instanceMatrix*pointOnSurface;
        #endif
        gardenSurface=(modelMatrix*pointOnSurface).xyz;`,
      );
      shader.fragmentShader='varying vec3 gardenSurface;\nuniform float gardenWeather;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',
        `#include <color_fragment>
        float streak=.48+.23*sin(gardenSurface.x*13.4+sin(gardenSurface.z*9.5))
          +.15*cos(gardenSurface.x*39.4+gardenSurface.z*23.9);
        float baseDamp=1.0-smoothstep(.04,.77,gardenSurface.y+streak*.32);
        float cloud=.37+.25*cos(gardenSurface.x*3.1+gardenSurface.y*1.6)*sin(gardenSurface.y*5.7+gardenSurface.z*11.2);
        diffuseColor.rgb*=mix(vec3(1.0),vec3(.34,.40,.25),gardenWeather*(baseDamp*.82+cloud*.32+streak*.11));`,
      );
    };
  }
  weatherLowerEdges(plaster,.72);
  weatherLowerEdges(concrete,.72);
  physicalSurfaceUV(gravel,1.23);

  const contactImage = document.createElement('canvas');
  contactImage.width=contactImage.height=64;
  const contactContext=contactImage.getContext('2d');
  const falloff=contactContext.createRadialGradient(32,32,1,32,32,31);
  falloff.addColorStop(0,'#1c1c14b5');
  falloff.addColorStop(.42,'#1c1c1457');
  falloff.addColorStop(1,'#1c1c1400');
  contactContext.fillStyle=falloff;
  contactContext.fillRect(0,0,64,64);
  const contactMap=new T.CanvasTexture(contactImage);
  const contactMaterial=new T.MeshBasicMaterial({map:contactMap,transparent:true,opacity:.66,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
  const contactGeo=new T.PlaneGeometry(1,1);
  contactGeo.rotateX(-Math.PI/2);
  function shadeContact(x,y,z,w,d,group='',yaw=0) {
    instance(contactGeo,contactMaterial,x,y+.002,z,w,1,d,0,yaw,0,white,group);
  }
  const botanical=material('#adb49e',{map:pinnateMap,side:T.DoubleSide,vertexColors:true,roughness:.89});
  const thicket=material('#bbc4a9',{map:twigMap,alphaTest:.39,vertexColors:true,side:T.DoubleSide,roughness:.86,envMapIntensity:.49});
  const detailedPlants = new T.Group();
  scene.add(detailedPlants);

  function instance(geometry, finish, x, y, z, sx, sy, sz, rx = 0, ry = 0, rz = 0, color = white, group = '') {
    transform.position.set(x, y, z);
    transform.rotation.set(rx, ry, rz);
    transform.scale.set(sx, sy, sz);
    transform.updateMatrix();
    store(geometry, finish, color, group);
  }

  function groveSection(x,z) {
    return x>22&&z<21?'east':x<9?'west':'rear';
  }

  function store(geometry, finish, color, group) {
    const woodland = group==='distantCrown'||group==='evergreenCrown';
    const foliage=group==='coppiceLeaves'||group==='backCrown'||group==='firNeedles';
    const {x,z}=transform.position;
    const cell=group==='distantWood'?'/'+Math.floor(x/14)+'/'+Math.floor(z/12)
      :woodland?'/'+Math.floor(x/7)+'/'+Math.floor(z/6):foliage?'/'+groveSection(x,z):'';
    const key = geometry.id + '/' + finish.id + '/' + group + cell;
    if (!bins.has(key)) bins.set(key, { geometry, finish, group, instances: [] });
    bins.get(key).instances.push([transform.matrix.clone(), new T.Color(color)]);
  }

  function box(finish, x, y, z, w, h, d, ry = 0, color = white) {
    instance(boxGeo, finish, x, y, z, w, h, d, 0, ry, 0, color);
  }

  const distantStem=new T.CylinderGeometry(.69,1,1,5,1,true);
  function rod(a, b, radius, finish, group = '') {
    transform.position.set((a[0]+b[0])/2, (a[1]+b[1])/2, (a[2]+b[2])/2);
    axis.set(b[0]-a[0], b[1]-a[1], b[2]-a[2]);
    transform.scale.set(radius, axis.length(), radius);
    transform.quaternion.setFromUnitVectors(up, axis.normalize());
    transform.updateMatrix();
    store(group==='distantWood'?distantStem:round, finish, white, group);
  }

  function architecturalRoof(x,y,z,w,d,height,finish,standingSeams=true) {
    const corner = [[x-w/2,y,z-d/2],[x+w/2,y,z-d/2],[x+w/2,y,z+d/2],[x-w/2,y,z+d/2]];
    const endA=[x-w/2,y+height,z], endB=[x+w/2,y+height,z];
    const verts = [...corner[0],...endA,...endB, ...corner[0],...endB,...corner[1],
      ...corner[3],...endB,...endA, ...corner[3],...corner[2],...endB,
      ...corner[0],...corner[3],...endA, ...corner[1],...endB,...corner[2]];
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(verts,3));
    geometry.computeVertexNormals();
    const mesh=new T.Mesh(geometry,finish);
    mesh.castShadow=mesh.receiveShadow=true;
    scene.add(mesh);
    if(!standingSeams) return;
    for(let i=0;i<Math.floor(w/.56);i++) {
      const rx=x-w/2+.24+i*.56;
      rod([rx,y+.021,z-d/2],[rx,y+height+.021,z],.010,finish);
      rod([rx,y+height+.021,z],[rx,y+.021,z+d/2],.010,finish);
    }
  }

  function gridSurface(height, x0, x1, z0, z1, material, horizontal = 36, vertical = 38) {
    const geometry = new T.PlaneGeometry(x1 - x0, z1 - z0, horizontal, vertical);
    geometry.rotateX(-Math.PI / 2);
    geometry.translate((x0+x1)/2, 0, (z0+z1)/2);
    const {position: pos, uv} = geometry.attributes;
    const ivyDistance=material===lawn ? new Float32Array(pos.count) : null;
    const bankOpening=ivyDistance ? new Float32Array(pos.count) : null;
    for (let i=0; i<pos.count; i++) {
      const x=pos.getX(i), z=pos.getZ(i);
      pos.setY(i,height(x,z));
      if(ivyDistance) {
        const depth=z-drapeToe(x);
        ivyDistance[i]=depth;
        if(x<12.5&&depth>-.72&&depth<1.01) bankOpening[i]=ivyEdgeOpening(x,depth);
      }
      uv.setXY(i,x*.5,z*.5);
    }
    if(ivyDistance) {
      geometry.setAttribute('ivyDistance',new T.Float32BufferAttribute(ivyDistance,1));
      geometry.setAttribute('bankOpening',new T.Float32BufferAttribute(bankOpening,1));
    }
    geometry.computeVertexNormals();
    const mesh = new T.Mesh(geometry, material);
    mesh.receiveShadow = true;
    scene.add(mesh);
    return mesh;
  }

  function terraceBankOffset(x) {
    return .94*T.MathUtils.smoothstep(x,4.22,5.91)*(1-T.MathUtils.smoothstep(x,8.96,10.48));
  }

  function bankToe(x) {
    const first=x-3.83, second=x-6.62, third=x-9.18, fourth=x-12.84;
    return 4.94+.14*Math.sin(x*1.12)+.07*Math.cos(x*2.7)
      -.23*Math.exp(-first*first*1.64)+.29*Math.exp(-second*second*1.17)
      -.23*Math.exp(-third*third*1.21)+.235*Math.exp(-fourth*fourth*.92);
  }

  function bankSection(x) {
    return T.MathUtils.smoothstep(x,8.06,8.54)*(1-T.MathUtils.smoothstep(x,16.40,17.10));
  }

  function profileToe(x) {
    const toe=bankToe(x)+terraceBankOffset(x);
    const edge=4.97-.42*T.MathUtils.smoothstep(x,8.55,10.43)+terraceBankOffset(x)
      +.10*T.MathUtils.smoothstep(x,10.85,11.70)+.035*Math.sin(x*5.31);
    return T.MathUtils.lerp(toe,edge,bankSection(x));
  }

  function drapeToe(x) {
    const arc=5.52+.32*Math.sin((x-3.1)*.52)-.49*T.MathUtils.smoothstep(x,8.15,11.38);
    const hollow=.19*Math.exp(-((x-8.91)**2)/.71);
    const tongue=.28*Math.exp(-((x-10.43)**2)/.48);
    return T.MathUtils.lerp(arc+hollow-tongue,profileToe(x),T.MathUtils.smoothstep(x,10.93,11.77));
  }

  function wallEdge(x) {
    return 7.40+Math.min(.99,Math.max(0,16.75-x)*.12)+.045*Math.cos(x*.6)+.018*Math.sin(x*5.2);
  }

  function wallCrest(x) {
    return 1.99+.025*Math.sin(x*3.3)+.025*Math.cos(x*.87);
  }

  function stoneFront(x) {
    return wallEdge(x)-(.17+.09*Math.sin((x-11.4)*.65))
      *T.MathUtils.smoothstep(x,10.64,11.50)*(1-T.MathUtils.smoothstep(x,15.52,17.05));
  }

  function stoneTop(x) {
    return wallCrest(x)+.067*T.MathUtils.smoothstep(x,10.95,11.53)*(1-T.MathUtils.smoothstep(x,15.5,17.1));
  }

  function stoneCap(x) {
    return stoneTop(x)+.011+.137*T.MathUtils.smoothstep(x,15.46,16.95)
      +.019*Math.sin(x*4.77)+.012*Math.cos(x*13.47)-.021*Math.sin(x*2.35+.6);
  }

  function yardHeight(x,z) {
    const staircase=site.stair;
    const blend=T.MathUtils.smoothstep(x,staircase.left-1.10,staircase.left-.10);
    const toe=bankToe(x)+terraceBankOffset(x);
    const rise=T.MathUtils.smoothstep(z,toe,toe+.87+.10*Math.sin(x*1.73+.82));
    const crest=T.MathUtils.smoothstep(z,5.75,7.78);
    const rough=.060*Math.sin(x*2.62+z*2.7)+.032*Math.sin(x*5.7-z*3.1)+.071*Math.cos(x*.94-z*1.18);
    let ground=.37+1.00*rise+.59*crest+.17*Math.max(0,Math.min(3.2,z-7.8))
      +rough*rise+.014*Math.sin(x*3.2+z*4.1);
    const edge=wallEdge(x), crestHeight=wallCrest(x);
    const behindFace=T.MathUtils.smoothstep(z,edge-.025,edge+.17);
    const wallInfluence=T.MathUtils.smoothstep(z,edge-.46,edge-.03)*(1-T.MathUtils.smoothstep(z,edge+.22,edge+.78));
    const exposure=.075+.25*Math.max(1-T.MathUtils.smoothstep(x,9.0,12.0),T.MathUtils.smoothstep(x,15.95,17.1));
    ground=T.MathUtils.lerp(ground,crestHeight-exposure+(exposure+.05)*behindFace,wallInfluence);
    const section=bankSection(x);
    if(section>0) {
      const foot=profileToe(x);
      const bed=T.MathUtils.smoothstep(x,11.48,13.36);
      const shoulder=foot+.74+.21*bed+.056*Math.cos(x*2.7);
      const face=T.MathUtils.smoothstep(z,foot-.045,shoulder);
      const lowerRise=.69-.54*bed+.028*Math.sin(x*3.51);
      const course=T.MathUtils.smoothstep(x,10.94,11.40);
      const localEdge=stoneFront(x), localTop=stoneTop(x);
      const brow=localTop-.34*course+.26*(1-course);
      const upper=T.MathUtils.smoothstep(z,shoulder-.12,localEdge);
      let grade=.37+lowerRise*face+(brow-.37-lowerRise)*upper
        +face*(.036*Math.sin(x*3.21-z*2.3)+.019*Math.cos(z*4.8+x));
      const lip=course*T.MathUtils.smoothstep(z,localEdge+.008,localEdge+.104);
      grade=T.MathUtils.lerp(grade,localTop+.033,lip);
      const bank=section*T.MathUtils.smoothstep(z,foot-.37,foot-.06)
        *(1-T.MathUtils.smoothstep(z,localEdge+.14,edge+.21));
      ground=T.MathUtils.lerp(ground,grade,bank);
      const backOfBed=T.MathUtils.smoothstep(x,10.96,11.35)*(1-T.MathUtils.smoothstep(x,13.84,14.20))
        *T.MathUtils.smoothstep(z,4.43,4.65)*(1-T.MathUtils.smoothstep(z,5.04,5.37));
      ground+=Math.max(0,.605-ground)*backOfBed;
    }
    const foot=drapeToe(x), depth=z-foot;
    const apron=T.MathUtils.smoothstep(z,Math.min(foot,toe)-.50,Math.min(foot,toe)-.18)
      *T.MathUtils.smoothstep(x,.01,.46)*(1-T.MathUtils.smoothstep(x,10.66,11.62))
      *(1-T.MathUtils.smoothstep(z,edge-.64,edge-.18));
    if(apron>0) {
      const swell=Math.exp(-((x-7.12)**2)/1.70);
      const shoulder=1.27+.18*Math.sin(x*.81)+.26*Math.exp(-((x-9.78)**2)/1.23);
      const face=T.MathUtils.smoothstep(depth,-.14,shoulder);
      const crown=T.MathUtils.smoothstep(z,foot+.31,edge-.10);
      const level=.37+(.70+.13*swell)*face+.88*crown
        +face*(.036*Math.sin(x*1.23+depth*2.7)+.018*Math.cos(x*3.1-depth*4.4));
      ground=T.MathUtils.lerp(ground,level,apron);
    }
    const byStair=.37+1.595*T.MathUtils.clamp((z-staircase.start)/(staircase.tread*staircase.count),0,1)
      +.17*Math.max(0,Math.min(3.2,z-7.8));
    const yard=ground*(1-blend)+byStair*blend;
    const top=staircase.start+staircase.tread*staircase.count;
    const overStair=Math.min(x-staircase.left,staircase.right-x);
    const landing=T.MathUtils.smoothstep(overStair,-.09,.12)*T.MathUtils.smoothstep(z,top-.10,top+.035)
      *(1-T.MathUtils.smoothstep(z,top+.18,top+.88));
    return T.MathUtils.lerp(yard,Math.max(yard,2.025),landing);
  }

  const {left: stepLeft, right: stepRight} = site.deckSteps;
  const stepWidth = stepRight-stepLeft;

  function height(x, z) {
    if (z <= 2.2) return 0;
    if (z <= 2.98 && x >= stepLeft && x <= stepRight) return .13 * Math.min(3, Math.ceil((z - 2.2) / .26));
    const { left, right, start, tread, count } = site.stair;
    if (x >= left && x <= right && z >= start && z <= start + tread * count) {
      return .395 + .145 * Math.min(count, Math.ceil((z - start) / tread));
    }
    return yardHeight(x,z);
  }

  const stairPotX=17.09, stairPotZ=5.78;
  const stairPotBase=1.111;
  function groundHeight(x,z) {
    const landing=x>stepLeft-.03&&x<stepRight+.03 ? .046*(1-T.MathUtils.smoothstep(z,2.95,3.54)) : 0;
    const path=x>10.9&&x<17.93 ? .026*(1-T.MathUtils.smoothstep(z,3.19,3.31)) : 0;
    let surfaceHeight=yardHeight(x,z)-.035+landing-path;
    if(x>15.9 && z>3.74 && z<7.56) {
      const offset=Math.max(site.stair.left-x,x-site.stair.right);
      const side=T.MathUtils.smoothstep(offset,-.045,.085)*(1-T.MathUtils.smoothstep(offset,.20,1.13));
      const toe=T.MathUtils.smoothstep(z,3.74,4.38)*(1-T.MathUtils.smoothstep(z,6.50,7.56));
      surfaceHeight+=side*toe*(.100+.048*Math.sin(z*9.3+x*2.7)+.032*Math.cos(z*4.1-x*8.6));
    }
    if(Math.abs(x-stairPotX)<.22 && Math.abs(z-stairPotZ)<.28) {
      const pocket=Math.hypot((x-stairPotX)/.22,(z-stairPotZ)/.28);
      surfaceHeight=T.MathUtils.lerp(surfaceHeight,stairPotBase+.007,1-T.MathUtils.smoothstep(pocket,.44,1));
    }
    if(x>10.9 && x<15.56 && z>4.60 && z<6.92) {
      const across=T.MathUtils.smoothstep(x,10.9,11.67)*(1-T.MathUtils.smoothstep(x,14.70,15.56));
      const uneven=.045*Math.sin(x*5.2)+.052*Math.sin(x*2.1);
      const rise=T.MathUtils.smoothstep(z+uneven,4.60,5.37);
      const join=1-T.MathUtils.smoothstep(z,5.56,6.92);
      surfaceHeight+=across*rise*join*Math.max(0,1.13+.062*T.MathUtils.smoothstep(x,13.50,14.46)+uneven-surfaceHeight);
    }
    if(x>16.13 && x<site.stair.left && z>7.23 && z<7.96) {
      const along=T.MathUtils.smoothstep(x,16.13,16.72)*(1-T.MathUtils.smoothstep(x,17.09,site.stair.left));
      const behind=z-stoneFront(x);
      const shoulder=T.MathUtils.smoothstep(behind,-.11,.055)*(1-T.MathUtils.smoothstep(behind,.14,.48));
      surfaceHeight+=along*shoulder*Math.max(0,stoneTop(x)+.078-surfaceHeight);
    }
    return surfaceHeight;
  }
  await yieldBuild();
  const yardMesh=gridSurface(groundHeight, 0, site.width, 2.96, site.depth, lawn, 125, 76);
  const vergeTerrain=yardMesh.geometry.attributes.position;
  const vergeStride=yardMesh.geometry.parameters.widthSegments+1;
  const gridX=vergeTerrain.getX(1)-vergeTerrain.getX(0);
  const gridZ=vergeTerrain.getZ(vergeStride)-vergeTerrain.getZ(0);
  function vergeSurface(x,z) {
    if(onStair(x,z,0) && z>=site.stair.start) return height(x,z);
    const u=(x-vergeTerrain.getX(0))/gridX, v=(z-vergeTerrain.getZ(0))/gridZ;
    const i=Math.floor(u), j=Math.floor(v), a=u-i, b=v-j, index=j*vergeStride+i;
    const east=vergeTerrain.getY(index+1), south=vergeTerrain.getY(index+vergeStride);
    return a+b<=1 ? (1-a-b)*vergeTerrain.getY(index)+a*east+b*south :
      (a+b-1)*vergeTerrain.getY(index+vergeStride+1)+(1-b)*east+(1-a)*south;
  }
  const { ground: surroundingGround, shade, shadeMap } = streetSurface(T, grassMap, seasonalLitter, winterCover);
  await yieldBuild();
  const lowerLaneHeight=(x,z)=>-2.95+.035*x+.055*z+.32*Math.sin((x+z)*.17)
    +T.MathUtils.smoothstep(-z,33.6,47.9)*(3.92+.40*Math.sin(x*.29))
    +T.MathUtils.smoothstep(Math.hypot(x-9,z-2),43,67)*(7.8+1.91*Math.sin(x*.31+z*.12)+1.4*Math.cos(x*.17-z*.28));
  const rearGround=(x,z)=>T.MathUtils.lerp(lowerLaneHeight(x,z),
    -2.6+.64*Math.sin(x*.058)+.039*z,T.MathUtils.smoothstep(z,15,32));
  // The foreground and the street share a height function. Drop the
  // underlay below the bank to prevent two nearly coplanar lawns flickering.
  gridSurface(lowerLaneHeight,-72,88,-76,-9,surroundingGround,84,38);
  gridSurface(lowerLaneHeight,-72,88,-9,2.96,surroundingGround,168,24);
  const underlay=(x,z)=>rearGround(x,z)-.35*T.MathUtils.smoothstep(z,2.96,4);
  gridSurface(underlay,-72,88,2.96,83,surroundingGround,84,48);
  const woodlandGround=(x,z)=>slope(z)-.02+.03*(z-site.depth)+.06*Math.sin(x*.45)
    +T.MathUtils.smoothstep(z,21,34)*(.68+.39*Math.sin(x*.29));
  function hillsideContext(x,z) {
    const extent=T.MathUtils.smoothstep(x,-10,-4)*(1-T.MathUtils.smoothstep(x,22.0,28.0))
      *(1-T.MathUtils.smoothstep(z,30,43));
    return T.MathUtils.lerp(rearGround(x,z)-.06,woodlandGround(x,z),extent);
  }
  function woodlandJoin(x,z) {
    const edge=T.MathUtils.clamp(x,0,site.width);
    const blend=T.MathUtils.smoothstep(z,site.depth,site.depth+2.18);
    const near=1-T.MathUtils.smoothstep(Math.abs(x-edge),0,1.42);
    const seam=T.MathUtils.lerp(hillsideContext(x,z),groundHeight(edge,site.depth),near);
    return T.MathUtils.lerp(seam,hillsideContext(x,z),blend);
  }
  for(const [left,right,columns] of [[-10,0,32],[0,site.width,125],[site.width,28,32]]) {
    await yieldBuild();
    gridSurface(woodlandJoin,left,right,site.depth,21,lawn,columns,38);
    gridSurface(hillsideContext,left,right,21,43,surroundingGround,columns,20);
  }
  function sideVerge(x,z) {
    // Let the lower courtyard slope up to meet the woods. The masonry
    // carries the difference in levels, not a stretched vertical grass plane.
    const edge=T.MathUtils.clamp(x,0,site.width);
    const behind=T.MathUtils.smoothstep(z,5.25,site.depth);
    const background=T.MathUtils.lerp(lowerLaneHeight(x,z),hillsideContext(x,z),behind);
    const near=1-T.MathUtils.smoothstep(Math.abs(x-edge),0,1.42);
    const shoulder=T.MathUtils.lerp(lowerLaneHeight(edge,z),groundHeight(edge,z),
      T.MathUtils.smoothstep(z,3.8,9.7));
    return T.MathUtils.lerp(background,shoulder,near);
  }
  for(const [left,right] of [[-10,0],[site.width,28]]) {
    gridSurface(sideVerge,left,right,2.96,site.depth,surroundingGround,44,76);
  }

  // Follow the surveyed stair profile with short stepped courses. Overlap
  // the terrain, including the small returns under the corners of the apron.
  const footing=material('#b5b4a1', { map: stoneWallMap, normalMap: stoneWallNormal,
    normalScale: new T.Vector2(.29,.29), roughness: .97 });
  physicalSurfaceUV(footing,.52,true);
  for(const [x,edge] of [[.028,0],[18.15,site.width]]) {
    const cap=(lo,hi,top)=>{
      const bottom=Math.min(sideVerge(edge,lo),sideVerge(edge,hi))-.48;
      const d=hi-lo, z=(lo+hi)/2;
      if(bottom>=top) return;
      box(footing,x,(bottom+top)/2,z,.177,top-bottom,d+.012);
      box(concrete,x,top+.035,z,.20,.071,d-.004,0,'#aba798');
    };
    cap(2.17,4.18,.276);
    for(let i=0;i<11;i++) {
      const z=4.18+i*.315;
      const top=Math.max(groundHeight(edge,z),groundHeight(edge,z+.315));
      cap(z,z+.315,top-.058);
    }
    for(let z=7.645;z<9.91;z+=.42) cap(z,z+.42,groundHeight(edge,z+.27)-.065);
  }
  box(concrete, stepLeft/2, -1.43, 2.28, stepLeft, 2.83, .22);
  box(concrete, (stepRight+18.17)/2, -1.43, 2.28, 18.17-stepRight, 2.83, .22);
  const terraceFascia=material('#b5b4ab',{map:plasterMap,normalMap:plasterNormal,
    normalScale:new T.Vector2(.29,.29),roughness:.96,envMapIntensity:.35});
  physicalSurfaceUV(terraceFascia,1.13);
  const courtRender=material('#a9a69b',{map:plasterMap,normalMap:plasterNormal,
    normalScale:new T.Vector2(.34,.34),roughness:.98,envMapIntensity:.26});
  physicalSurfaceUV(courtRender,.92);
  const courtUV=courtRender.onBeforeCompile;
  courtRender.onBeforeCompile=shader=>{
    courtUV(shader);
    shader.vertexShader='varying vec3 courtPoint;\n'+shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
        courtPoint=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;`);
    shader.fragmentShader='varying vec3 courtPoint;\n'+shader.fragmentShader
      .replace('#include <map_fragment>', `#include <map_fragment>
        float runoff=sin(courtPoint.z*16.3+.95*sin(courtPoint.z*31.7));
        float mineralFleck=sin(courtPoint.z*114.5+9.3*courtPoint.y)*cos(courtPoint.y*95.4);
        float splash=1.0-smoothstep(-2.31,-1.52,courtPoint.y+.15*runoff);
        diffuseColor.rgb*=1.0-.17*splash+.032*mineralFleck+.065*runoff;`)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        float underLip=exp(-max(0.0,-.36-courtPoint.y)*6.8);
        float lightFromLane=.41+.28*smoothstep(-1.07,1.54,courtPoint.z);
        float bottomLight=mix(.76,1.0,smoothstep(-2.25,-.61,courtPoint.y));
        reflectedLight.indirectDiffuse*=lightFromLane*bottomLight*(1.0-.35*underLip);
        reflectedLight.indirectSpecular*=.42;`);
  };
  box(terraceFascia,10.655,-.190,.36,.19,.342,3.80);
  box(concrete,10.65,-.350,.36,.191,.026,3.80,0,'#7c7970');
  box(courtRender,10.574,-1.395,.36,.102,2.073,3.76);
  box(courtRender,10.515,-2.337,.36,.225,.208,3.74,0,'#908a81');
  box(plaster, 7.95,-1.7,-.26,5.25,3.02,2.9);
  box(plaster,1.05,-1.8075,-.04,5.78,2.675,2.63);
  box(plaster,1.05,-.1825,1.204,5.78,.575,.142);
  for(const x of [-1.77,3.87]) box(plaster,x,-.1825,-.04,.14,.575,2.63);
  const lawnPaving=gravel.clone();
  lawnPaving.color.set('#bbb9ad');
  lawnPaving.vertexColors=true;
  lawnPaving.normalScale.set(.39,.39);
  physicalSurfaceUV(lawnPaving,1.53);
  const pavingUV=lawnPaving.onBeforeCompile;
  lawnPaving.onBeforeCompile=shader=>{
    pavingUV(shader);
    shader.uniforms.seasonalLitter=seasonalLitter;
    shader.fragmentShader='uniform float seasonalLitter;\n'+shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec2 stonePosition=vMapUv/1.53;
      float pocket=.51+.26*sin(stonePosition.x*8.6+.7*sin(stonePosition.x*2.95))
        +.19*cos(stonePosition.x*21.7-5.0*stonePosition.y);
      float verge=1.0-smoothstep(.02,.17,3.019-stonePosition.y+.05*sin(stonePosition.x*15.3));
      float deposits=verge*smoothstep(.21,.76,pocket);
      float damp=smoothstep(.39,.95,seasonalLitter);
      diffuseColor.rgb*=mix(vec3(1),vec3(.49,.54,.39),deposits*(.52+.25*damp));
      float washed=smoothstep(.19,.62,sampledDiffuseColor.g);
      diffuseColor.rgb*=.91+.14*washed+.135*pocket;`);
  };
  lawnPaving.customProgramCacheKey=()=> 'garden-lawn-paving';
  const mortar=material('#67665c',{map:stoneMap,roughness:.98});
  physicalSurfaceUV(mortar,1.2);
  box(mortar,14.19,.286,2.64,7.72,.114,.76);
  box(gravel,14.43,.312,3.075,7.00,.047,.222,0,'#a49e8c');
  const turfPavers={positions:[],colors:[],uv:[],indices:[]};
  const pavementSeed=randomSequence(488014);
  const paverColor=new T.Color();
  for(let left=10.33;left<18.049;) {
    let right=Math.min(18.05,left+.44+.37*pavementSeed());
    if(18.05-right<.23) right=18.05;
    const minX=left+(left===10.33?0:.0027),maxX=right-(right===18.05?0:.0027);
    const start=2.44,end=3.019;
    const chip=.008+.014*pavementSeed();
    const pitch=.0018*(pavementSeed()-.5);
    const slabs=['#a0a299','#b6b5aa','#adafa5','#a7a69a','#b4b1a3'];
    paverColor.set(slabs[Math.floor(pavementSeed()*slabs.length)]);
    const outline=[[minX+chip,start],[maxX-chip*.59,start],[maxX,start+chip],
      [maxX,end-chip*.72],[maxX-chip*1.72,end],[minX+chip*.83,end],[minX,end-chip],[minX,start+chip*.82]];
    const first=turfPavers.positions.length/3;
    const put=(x,y,z,shade)=>{
      turfPavers.positions.push(x,y,z);
      turfPavers.colors.push(paverColor.r*shade,paverColor.g*shade,paverColor.b*shade);
      turfPavers.uv.push(x,z);
    };
    put((minX+maxX)*.5,.365,(start+end)*.5,1.04);
    for(const [x,z] of outline) {
      put(x,.365+(z-start)*pitch,z,.91+.11*pavementSeed());
      put(x,.341,z,.70+.13*pavementSeed());
    }
    for(let i=0;i<outline.length;i++) {
      const a=first+1+2*i,b=first+1+2*((i+1)%outline.length);
      turfPavers.indices.push(first,b,a,a,b,a+1,b,b+1,a+1);
    }
    left=right;
  }
  plantMesh(turfPavers,lawnPaving);
  box(concrete,3.01,.158,2.63,6.02,.316,.76);
  box(concrete,14.19,.17,2.44,7.72,.34,.36);
  const wellSections=2, wellBayWidth=1.262;
  const wellRight=4.79, wellLeft=wellRight-wellSections*wellBayWidth, wellBack=-1.52, wellFront=1.48;
  const wellWidth=wellRight-wellLeft, wellDepth=wellFront-wellBack;
  const wellMid=(wellLeft+wellRight)*.5, wellCenter=(wellBack+wellFront)*.5;
  const wellGlassSlope=.064;
  const paneHeight=z=>.511-wellGlassSlope*(z-wellBack);
  function gravelGrade(x,z) {
    const across=T.MathUtils.smoothstep(x,wellRight+.11,5.79);
    const opening=T.MathUtils.smoothstep(z,wellFront-.16,2.38);
    return .256+.082*Math.max(across,opening)+.004*Math.sin(z*12.7+x*8.15)*(1-across)*(1-opening);
  }
  const lightwellGravel=gravel.clone();
  physicalSurfaceUV(lightwellGravel,.98);
  const lightwellGravelUV=lightwellGravel.onBeforeCompile;
  lightwellGravel.onBeforeCompile=shader=>{
    lightwellGravelUV(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      vec2 bed=vMapUv/.98;
      float drift=.5+.3*sin(bed.y*11.7+bed.x*17.0)+.2*cos(bed.y*26.7-bed.x*9.6);
      float wellEdge=1.0-smoothstep(.014,.195,abs(bed.x-4.96)+.044*(drift-.5));
      float planterEdge=1.0-smoothstep(.010,.142,abs(bed.x-5.98)+.037*(drift-.5));
      float wallEdge=1.0-smoothstep(.031,.28,bed.y+1.45);
      float frontEdge=(1.0-smoothstep(${wellFront.toFixed(2)}+.025,${wellFront.toFixed(2)}+.18,bed.y+.027*drift))
        *smoothstep(2.12,2.27,bed.x)*(1.0-smoothstep(4.79,4.92,bed.x));
      float shade=max(.38*frontEdge,max(.47*wellEdge,max(.55*planterEdge,.36*wallEdge)));
      vec3 mineralShade=vec3(.62,.59,.53);
      diffuseColor.rgb*=mix(vec3(1.0),mineralShade,shade);
      float grain=dot(sampledDiffuseColor.rgb,vec3(.2126,.7152,.0722));
      float pale=smoothstep(.13,.53,grain);
      diffuseColor.rgb*=mix(vec3(.89,.82,.73),vec3(1.19,1.14,1.10),pale)*(.96+.10*drift);
      float boundary=smoothstep(2.42,3.00,bed.y+.131*(drift-.5));
      float tuck=1.0-smoothstep(4.55,5.16,bed.x);
      float greenDust=boundary*tuck*smoothstep(.26,.78,drift+.18*grain);
      diffuseColor.rgb*=mix(vec3(1),vec3(.54,.66,.45),greenDust*.64);`);
  };
  lightwellGravel.customProgramCacheKey=()=>'lightwell-gravel';
  const gravelJoin=2.49;
  gridSurface(gravelGrade,-.05,wellLeft-.057,-1.45,wellFront-.044,lightwellGravel,18,22);
  box(soil,(wellLeft-.107)/2,-.18,.003,wellLeft-.007,.82,2.91);
  gridSurface(gravelGrade,wellRight+.057,6.02,-1.45,gravelJoin,lightwellGravel,16,28);
  box(soil,5.434,.10,.52,1.17,.282,3.94);
  gridSurface((x,z)=>gravelGrade(wellRight+.057,z),
    -.05,wellRight+.057,wellFront-.044,gravelJoin,lightwellGravel,32,12);
  gridSurface((x,z)=>.338+.027*T.MathUtils.smoothstep(z,gravelJoin,2.83),
    -.05,6.02,gravelJoin,3.018,lightwellGravel,36,8);
  box(soil,2.40,-.165,1.963,4.90,.801,1.06);
  const looseChips=new T.SphereGeometry(1,5,2);
  const loosePositions=looseChips.attributes.position;
  for(let i=0;i<loosePositions.count;i++) {
    const x=loosePositions.getX(i),y=loosePositions.getY(i),z=loosePositions.getZ(i);
    const fracture=.89+.13*Math.sin(x*17+z*28)+.08*Math.cos(y*6.4+z*13);
    loosePositions.setXYZ(i,x*fracture+.16*y,y*(.81+.14*z),z*fracture-.19*y);
  }
  looseChips.computeVertexNormals();
  const looseStone=material('#ffffff',{roughness:.97,envMapIntensity:.22});
  const looseColors=['#b5a78c','#a99d88','#c5b9a2','#918778','#d3cabb','#aba496','#756c61'];
  const scree=randomSequence(487049);
  for(let i=0;i<1100;i++) {
    const x=4.978+.988*scree(),z=-1.42+3.75*scree();
    const grain=.0044+.013*scree()**2;
    const edgeFade=T.MathUtils.smoothstep(Math.min(x-4.97,5.978-x),.007,.14);
    const tintScale=(.76+.30*scree())*(.70+.30*edgeFade);
    const colorIndex=Math.floor(looseColors.length*scree());
    tint.set(looseColors[colorIndex]).multiplyScalar(tintScale);
    instance(looseChips,looseStone,x,gravelGrade(x,z),z,grain,grain*(.34+.42*scree()),grain*(.56+.42*scree()),
      (scree()-.5)*.8,scree()*Math.PI*2,(scree()-.5)*.92,tint,'grit');
  }
  const { left, right, back, front } = site.deck;
  box(soil, (left+right)/2, -.235, (back+front)/2, right-left, .42, front-back, 0, '#42342b');
  const boardWidth = .143;
  const deckVertices=[], deckUV=[], deckLayouts=[];
  const timberTemplate=new T.BoxGeometry(1,1,1,3,3,3);
  const {position:deckPos,uv:deckUv,normal:deckNormalDirection}=timberTemplate.attributes;
  const deckIndex=timberTemplate.index;
  function timberUV(value,width,eased) {
    if(value<.1 ||value>.9) return value;
    const inset=eased/width;
    return value<.5?inset:1-inset;
  }
  const timberWeather=randomSequence(29371);
  for(let row=0; back+(row+.5)*boardWidth<front; row++) {
    if ((row & 7) === 0) await yieldBuild();
    const z=back+(row+.5)*boardWidth, split=left+1.3+random()*2.2;
    for(const [x0,x1] of [[left,split],[split,right]]) {
      const band=Math.floor(random()*12), offset=random(), y=.003-random()*.002;
      const seed=timberWeather();
      const eased=.0013+.0008*timberWeather();
      const length=x1-x0;
      const center=(x0+x1)/2;
      for(let i=0;i<deckIndex.count;i++) {
        const v=deckIndex.getX(i);
        const px=deckPos.getX(v), py=deckPos.getY(v), pz=deckPos.getZ(v);
        const outerEnd=px<0 ? x0===left : x1===right;
        const outerEdge=pz<0 ? row===0 : z+boardWidth>=front;
        const halfLength=(length-(outerEnd ? .004 : .006))/2;
        const halfWidth=(boardWidth-(outerEdge ? .005 : .008))/2;
        const nx=Math.abs(px)>.49?Math.sign(px):0;
        const ny=Math.abs(py)>.49?Math.sign(py):0;
        const nz=Math.abs(pz)>.49?Math.sign(pz):0;
        const bevel=eased/Math.hypot(nx,ny,nz);
        deckVertices.push(
          center+Math.sign(px)*(halfLength-eased)+nx*bevel,
          y-.019+Math.sign(py)*(.019-eased)+ny*bevel,
          z+Math.sign(pz)*(halfWidth-eased)+nz*bevel,
        );
        const u=timberUV(deckUv.getX(v),Math.abs(deckNormalDirection.getX(v))>.5?2*halfWidth:2*halfLength,eased);
        const t=timberUV(deckUv.getY(v),Math.abs(deckNormalDirection.getY(v))>.5?2*halfWidth:.038,eased);
        deckUV.push(offset+(band%2 ? u : 1-u)*length/2.45,1-(band+.085+(1-t)*.83)/12);
        deckLayouts.push(x0,x1,z,seed);
      }
      for(const x of [x0+.055,x1-.055]) for(const side of [-.031,.031])
        instance(round,metal,x,y+.0001,z+side,.0032,.0007,.0032,0,0,0,'#5d584f');
    }
  }
  timberTemplate.dispose();
  await yieldBuild();
  const deckSurface=new T.BufferGeometry();
  deckSurface.setAttribute('position',new T.Float32BufferAttribute(deckVertices,3));
  deckSurface.setAttribute('uv',new T.Float32BufferAttribute(deckUV,2));
  deckSurface.setAttribute('boardLayout',new T.Float32BufferAttribute(deckLayouts,4));
  deckSurface.computeVertexNormals();
  const decking=new T.Mesh(deckSurface,terraceDeck);
  decking.receiveShadow=true;
  scene.add(decking);

  function steps(x, z, w, n, tread, rise, base) {
    const scatter=randomSequence(62951);
    const fallenTones=['#bc8b53','#cda271','#826144','#b7a16e','#969b57','#d0b680'];
    for (let i=0;i<n;i++) {
      const top=base+(i+1)*rise, cz=z+(i+.5)*tread;
      if(n===3) {
        box(charcoal,x,top-.094,cz,.0023,.128,tread+.001,0,'#5c5246');
        for(const half of [-1,1]) {
          const light=.90+random()*.10;
          instance(terraceStep,terraceStone,x+half*w*.25,top-.084,cz,1,1,1,
            0,0,0,tint.setRGB(light,light,light));
        }
      } else {
        const dominantSide=i%5<3?1:-1;
        for(let leaf=0;leaf<19+(i%4)*3;leaf++) {
          const side=leaf%5<4?dominantSide:-dominantSide;
          const edge=1-(leaf%8===0?.34:.12)*scatter();
          const across=side*(edge*.51-.027)*w;
          const depth=(scatter()-.5)*(tread-.051);
          const size=.009+scatter()**1.4*.042;
          instance(curls[(i+leaf)%2],botanical,x+across,top+.0018,cz+depth,size,.024,size*.84,
            (scatter()-.5)*.24,scatter()*Math.PI*2,(scatter()-.5)*.21,fallenTones[(i+leaf)%fallenTones.length],'stairEdgeLeaves');
        }
      }
    }
  }
  steps((stepLeft+stepRight)/2, 2.2, stepWidth, 3, .26, .13, 0);
  sideStairSurface(site.stair,.145,.395);
  steps((site.stair.left+site.stair.right)/2, site.stair.start, site.stair.right-site.stair.left, site.stair.count, site.stair.tread, .145, .395);

  function bed(x, y, z, width, depth, h, finish, cap) {
    box(soil, x, y+h-.065, z, width-.04, .11, depth-.04);
    for (const sign of [-1, 1]) {
      box(finish, x, y+h/2, z+sign*(depth/2-.055), width, h, .11);
      box(finish, x+sign*(width/2-.055), y+h/2, z, .11, h, depth-.22);
      if (cap) {
        instance(foldedCap,zinc,x,y+h,z+sign*(depth/2-.055),width+.025,.018,.137);
        instance(foldedCap,zinc,x+sign*(width/2-.055),y+h,z,depth-.25,.018,.137,0,Math.PI/2);
      }
    }
  }

  const bedEnd=10.38, bedWidth=bedEnd-stepRight, bedFront=site.deck.front;
  const bedBack=2.924, bedRockHeight=.535;
  const planterCopingZ=2.785, planterCopingY=bedRockHeight+.009, planterCopingThickness=.029;
  const planterCopingTop=planterCopingY+planterCopingThickness/2;
  const plantShade={value:null}, plantOpacity={value:1};
  const roseRender=material('#e2d8d9',{map:renderMap,normalMap:plasterNormal,
    normalScale:new T.Vector2(.29,.29),roughness:.96});
  const roseSoil=soil.clone();
  physicalSurfaceUV(roseRender,1.63);
  physicalSurfaceUV(roseSoil,1.45);
  for(const [finish,surface] of [[roseRender,'wall'],[roseSoil,'soil']]) {
    const mapped=finish.onBeforeCompile;
    finish.onBeforeCompile=shader=>{
      mapped(shader);
      Object.assign(shader.uniforms,{plantShade,plantOpacity,planterSoil:{value:surface==='soil'}});
      shader.vertexShader='varying vec3 planterPoint;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n planterPoint=(instanceMatrix*vec4(position,1.0)).xyz;');
      shader.fragmentShader='varying vec3 planterPoint; uniform sampler2D plantShade; uniform float plantOpacity; uniform bool planterSoil;\n'+shader.fragmentShader
        .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
          float across=(planterPoint.x-${stepRight.toFixed(3)})/${bedWidth.toFixed(3)};
          float height=planterPoint.y/${bedRockHeight.toFixed(3)};
          float depth=(planterPoint.z-${bedFront.toFixed(3)})/${(bedBack-bedFront).toFixed(3)};
          if(planterSoil) {
            float coverage=texture2D(plantShade,clamp(vec2(across,depth),0.0,1.0)).b*plantOpacity;
            reflectedLight.indirectDiffuse*=mix(vec3(1),vec3(.39,.45,.43),coverage);
            reflectedLight.indirectSpecular*=1.0-.52*coverage;
          } else {
            vec2 wallCoverage=texture2D(plantShade,clamp(vec2(across,height),0.0,1.0)).rg;
            vec3 worldNormal=inverseTransformDirection(normal,viewMatrix);
            float rear=smoothstep(.15,.83,depth);
            float coverage=mix(wallCoverage.r,wallCoverage.g,rear)*plantOpacity;
            float foot=1.0-smoothstep(.02+.025*sin(planterPoint.x*7.9),.17,height);
            float facing=1.0-abs(worldNormal.y);
            float pore=sampledDiffuseColor.g;
            float gathers=smoothstep(.56,.94,height+.06*sin(planterPoint.x*27.4))*(.48+.52*pore)*coverage;
            reflectedLight.indirectDiffuse*=mix(vec3(1),vec3(.46,.51,.55),coverage*facing);
            reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.067,.080,.110)*(1.0-rear*.46)*(1.0-coverage*.85);
            reflectedLight.directDiffuse*=1.0-facing*(.18*gathers+.12*foot);
          }`);
    };
  }
  function terraceBed(x0,x1,z0,height,wallFinish,soilFinish) {
    const back=planterCopingZ-.139, width=x1-x0, depth=back-z0, x=(x0+x1)/2;
    box(soilFinish,x,height-.085,(z0+back)/2+.035,width-.12,.12,depth-.07);
    box(wallFinish,x,height/2,z0+.045,width,height,.09);
    instance(foldedCap,zinc,x,height,z0+.045,width+.014,.018,.105);
    const run=depth-.09, middle=z0+.09+run/2;
    for(const side of [x0+.045,x1-.045]) {
      box(wallFinish,side,height/2,middle,.09,height,run);
      instance(foldedCap,zinc,side,height,middle+.00375,run-.0075,.018,.105,0,Math.PI/2);
    }
  }
  terraceBed(stepRight,bedEnd,bedFront,.48,roseRender,roseSoil);
  highPlanterBack(stepRight,bedEnd,roseRender);
  terraceBed(stepLeft-.72,stepLeft,-1.45,.47,plinth,soil);
  highPlanterBack(.18,stepLeft,plinth);

  {
    const sheath=material('#b5b1a5',{roughness:.72});
    const offsets=[.018,.19,.38,.55,.72,.91,1.08,1.27,1.44,1.63,1.81,1.98,2.16,bedWidth-.018];
    const heights=[.475,.451,.463,.443,.456,.474,.453,.444,.463,.474,.449,.46,.447,.475];
    const cordDepth=bedFront-.008;
    for(let i=1;i<offsets.length;i++){
      const left=stepRight+offsets[i-1], right=stepRight+offsets[i];
      const start=[left,heights[i-1],cordDepth], end=[right,heights[i],cordDepth];
      const mid=[(left+right)/2,(start[1]+end[1])/2-.005,cordDepth-.002];
      rod(start,mid,.0015,sheath);
      rod(mid,end,.0015,sheath);
      if(i===offsets.length-1) break;
      const tip=[right+.008*Math.sin(i*2.7),end[1]-.042-.006*Math.cos(i*1.7),cordDepth-.005];
      rod(end,tip,.0021,sheath);
      instance(foliageGeo,sheath,...tip,.012,.007,.010,0,0,.2*Math.sin(i),'#fafaff');
    }
  }
  const chalkChip=material('#e2e1d8',{map:stoneMap,roughness:.92});
  const chipGeo=new T.SphereGeometry(1,5,2);
  const chips=randomSequence(3491);
  const chalkFill=material('#e5e4db',{map:pavingMap,roughness:.96});
  physicalSurfaceUV(chalkFill,1);
  const chalkUV=chalkFill.onBeforeCompile;
  chalkFill.onBeforeCompile=shader=>{
    chalkUV(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      vec2 chipUV=vMapUv/vec2(.68,.17);
      vec2 chipScale=vec2(.996,.161);
      vec2 chipAtlas=vec2(.002,.17)+fract(chipUV)*chipScale;
      diffuseColor*=textureGrad(map,chipAtlas,dFdx(chipUV)*chipScale,dFdy(chipUV)*chipScale);`);
  };
  chalkFill.customProgramCacheKey=()=>'garden-planter-chalk';
  box(chalkFill,stepLeft-.36,.456,.60,.52,.013,4.07);
  for(let i=0;i<2000;i++) {
    const x=stepLeft-.605+chips()*.489,z=-1.342+chips()*3.98;
    const r=.008+chips()*.016;
    const g=.64+chips()*.34;
    instance(chipGeo,chalkChip,x,.462+chips()*.011,z,r,r*(.42+.26*chips()),r*(.55+.50*chips()),
      (chips()-.5)*1.8,chips()*6.28,(chips()-.5)*1.8,tint.setRGB(g,g*.996,g*.97),'grit');
  }
  function highPlanterBack(x0,x1,finish) {
    const z=planterCopingZ, height=bedRockHeight, width=x1-x0;
    box(finish,(x0+x1)/2,height*.5,z,width,height,.278);
    for(let i=0,count=Math.ceil(width/.99);i<count;i++) {
      const length=width/count, x=x0+(i+.5)*length;
      instance(foldedCap,zinc,x,planterCopingY,z,length-.002,planterCopingThickness,.302,0,0,0,i%3===0?'#d7d9d4':'#f6f7ee');
      box(metal,x,height-.007,z-.147,length,.019,.009,0,'#a0a5a4');
    }
  }
  const lawnBed={x:12.50,z:4.15,width:2.76,depth:.94,height:.17};
  const lawnBedTop=.34+lawnBed.height;
  const planterRender=material('#eeede9',{map:renderMap,normalMap:plasterNormal,
    normalScale:new T.Vector2(.29,.29),roughness:.96});
  physicalSurfaceUV(planterRender,1.1,true);
  const renderUV=planterRender.onBeforeCompile;
  planterRender.onBeforeCompile=shader=>{
    renderUV(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float damp=(1.0-smoothstep(.03,.41,vMapUv.y))*(.5+.25*sin(vMapUv.x*21.)+.2*sin(vMapUv.x*47.));
      float mottling=.52+.28*sin(vMapUv.x*42.1+vMapUv.y*16.7)+.18*cos(vMapUv.x*17.6-vMapUv.y*34.8);
      reflectedLight.indirectDiffuse+=vec3(.185,.204,.230)*(.66+.34*diffuseColor.g)*(1.-.71*damp)*(.93+.14*mottling);
      reflectedLight.directDiffuse*=1.-.18*damp;`);
  };
  planterRender.customProgramCacheKey=()=>'lawn-planter-render';
  const planterRail=material('#888582',{map:renderMap,roughness:.92});
  physicalSurfaceUV(planterRail,1.8);
  const planterSoil=lawnBedTop+.022;
  {
    const {x,z,width,depth,height}=lawnBed;
    const inset=.064, rail=.016;
    for(const sign of [-1,1]) {
      box(planterRender,x,lawnBedTop-height/2,z+sign*(depth/2-.045),width,height,.09,0,'#f1f0e9');
      box(planterRender,x+sign*(width/2-.045),lawnBedTop-height/2,z,.09,height,depth-.18,0,'#f1f0e9');
      box(planterRail,x,lawnBedTop+.031,z+sign*(depth/2-inset),width-2*inset+rail,.064,rail);
      box(planterRail,x+sign*(width/2-inset),lawnBedTop+.031,z,rail,.064,depth-2*inset-rail);
    }
    box(soil,x,planterSoil-.03,z,width-2*inset-rail,.06,depth-2*inset-rail,0,'#c7ab98');
    const litter=randomSequence(4875);
    const litterColors=['#553e33','#745548','#976d50','#bf9977','#d7bd99','#ada38f'];
    for(let i=0;i<580;i++) {
      const px=x+(litter()-.5)*(width-.19), pz=z+(litter()-.5)*(depth-.19);
      const size=.006+litter()**2*.022;
      instance(chipGeo,chalkChip,px,planterSoil+.002,pz,size,.003+litter()*.005,size*(.28+litter()*.63),
        litter()*.27,litter()*Math.PI,litter()*.29,litterColors[Math.floor(litter()*litterColors.length)],'grit');
    }
  }
  function inLawnBed(x,z,padding=0) {
    return Math.abs(x-lawnBed.x)<lawnBed.width/2+padding && Math.abs(z-lawnBed.z)<lawnBed.depth/2+padding;
  }
  const troughZ=2.46;
  for (let i=0; i<3; i++) {
    bed(11.45+i*1.04, .35, troughZ, .95, .36, .16, charcoal);
  }

  const privacyScreen=material('#616761',{roughness:.97,envMapIntensity:.25});
  privacyScreen.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 screenPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', `#include <begin_vertex>
        screenPoint=uv;
        #ifdef USE_INSTANCING
          vec2 screenSize=vec2(length(instanceMatrix[0].xyz),length(instanceMatrix[1].xyz));
          screenPoint=(position.xy+.5)*screenSize;
        #endif`);
    shader.fragmentShader='varying vec2 screenPoint;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        vec2 n=screenPoint*vec2(48.0,126.0);
        vec2 clarity=1.0-smoothstep(vec2(.26),vec2(.73),fwidth(n));
        float warp=sin(n.x)*clarity.x, weft=cos(n.y)*clarity.y;
        float crease=sin(screenPoint.x*23.2+sin(screenPoint.y*5.4));
        float clothShade=.97+.032*crease+.049*warp+.035*weft;
        float hem=(1.0-smoothstep(.005,.022,screenPoint.y))+
          smoothstep(.791,.805,screenPoint.y)*(1.0-step(1.0,screenPoint.y));
        diffuseColor.rgb*=clothShade*(1.0-.12*hem);`);
  };
  function rail(a, b, ground, screen) {
    const length = Math.hypot(b[0]-a[0], b[1]-a[1]);
    const count = Math.ceil(length / .14);
    for (let i=0; i<=count; i++) {
      const f = i / count;
      const x = a[0]+(b[0]-a[0])*f, z = a[1]+(b[1]-a[1])*f;
      const thickness = i % 7 === 0 ? .032 : .013;
      box(metal, x, ground+.47, z, thickness, .93, thickness);
    }
    const x=(a[0]+b[0])*.5,z=(a[1]+b[1])*.5;
    const angle=-Math.atan2(b[1]-a[1],b[0]-a[0]);
    box(metal,x,ground+.075,z,length,.033,.031,angle);
    box(metal,x,ground+.96,z,length,.039,.045,angle);
    if(screen) box(privacyScreen,x,ground+.49,z,length,.81,.010,angle,'#b9c1bc');
  }
  rail([.09,-1.45],[.09,2.95],.26,false);
  rail([10.67,-1.55],[10.67,2.18],.01,true);
  rail([10.67,2.23],[18.06,2.23],.35,false);
  rail([18.06,2.23],[18.06,2.98],.35,false);
  rail([10.67,2.18],[10.67,2.23],.01,true);

  const attic=material('#b77666',{map:plasterMap,normalMap:plasterNormal,normalScale:new T.Vector2(.15,.15)});
  physicalSurfaceUV(attic,.96);
  const atticUV=attic.onBeforeCompile;
  attic.onBeforeCompile=shader=>{
    atticUV(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>', `#include <map_fragment>
      float panel=vMapUv.x*2.445;
      float joint=1.0-smoothstep(.008,.025+fwidth(panel),abs(fract(panel+.5)-.5));
      float tint=sin(floor(panel+.5)*2.39996)*.037;
      diffuseColor.rgb*=1.0+tint-.29*joint;`);
  };
  attic.customProgramCacheKey=()=>'garden-side-cladding';
  const roofMetal=material('#a1a39e',{roughness:.65,side:T.DoubleSide});
  // The return faces open sky above the sloping lane.
  const sidePlaster=plaster.clone();
  sidePlaster.color.set('#fff7ed');
  sidePlaster.onBeforeCompile=shader=>{
    plaster.onBeforeCompile(shader);
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float openSky=smoothstep(-1.1,1.8,gardenSurface.y);
      float laneShade=smoothstep(10.96,11.05,gardenSurface.x)
        *(1.0-smoothstep(-1.41,.03,gardenSurface.y))
        *smoothstep(-6.48,-4.24,gardenSurface.z);
      reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(1.37,1.42,1.50),openSky)
        *mix(vec3(1.),vec3(.39,.43,.48),laneShade);
      reflectedLight.indirectSpecular*=1.0-.52*laneShade;`);
  };
  const returnLeft=10.58, returnRight=11.08, returnBack=-7.56, returnFront=-2.20;
  const sideBays=[
    [-3.76,-.90,.75,1.52],[-3.76,1.20,.75,1.34],[-3.76,3.67,.75,1.61],[-2.90,6.32,1.34,1.41],
  ];
  const lowerDoor={back:-3.058,front:-2.335,sill:-2.32,head:-.61};
  box(sidePlaster,(.60+returnLeft)/2,1.195,-4.88,returnLeft-.60,8.31,5.36);
  function sideWall(finish,back,front,bottom,top,holes) {
    const levels=[bottom,top,...holes.flatMap(h=>[h.sill,h.head])].sort((a,b)=>a-b);
    for(let i=1;i<levels.length;i++) {
      const low=levels[i-1], high=levels[i];
      let edge=back;
      const strip=end=>{
        if(end>edge && high>low) box(finish,(returnLeft+returnRight)/2,(low+high)/2,(edge+end)/2,
          returnRight-returnLeft,high-low,end-edge);
      };
      for(const h of holes) {
        if(low<h.sill || high>h.head) continue;
        strip(h.back);
        edge=h.front;
      }
      strip(front);
    }
  }
  const holes=sideBays.map(([z,y,w,h])=>({back:z-w/2,front:z+w/2,sill:y-h/2,head:y+h/2}));
  sideWall(sidePlaster,returnBack,returnFront,-2.96,5.35,[...holes.slice(0,3),lowerDoor]);
  sideWall(attic,-7.57,-2.09,5.35,7.39,holes.slice(3));
  const accessHeight=lowerDoor.head-lowerDoor.sill;
  const accessWidth=lowerDoor.front-lowerDoor.back;
  const accessY=(lowerDoor.sill+lowerDoor.head)/2;
  const accessZ=(lowerDoor.back+lowerDoor.front)/2;
  const recessedDoor=material('#333b3d',{roughness:.72,envMapIntensity:.22});
  const doorChannel=material('#545451',{roughness:.87,envMapIntensity:.29});
  box(recessedDoor,10.945,accessY,accessZ,.029,accessHeight-.071,accessWidth-.094);
  for(const z of [lowerDoor.back+.024,lowerDoor.front-.024]) {
    box(doorChannel,10.996,accessY,z,.142,accessHeight,.048);
  }
  box(doorChannel,10.996,lowerDoor.head-.027,accessZ,.142,.054,accessWidth);
  box(terraceFascia,11.19,lowerDoor.sill-.053,accessZ,.42,.106,accessWidth+.118);
  rod([10.984,accessY-.12,accessZ+.21],[10.984,accessY+.065,accessZ+.21],.011,metal);
  box(attic,(.60+returnLeft)/2,6.37,-4.895,returnLeft-.60,2.04,5.35);
  for(const x of [.61,11.07]) {
    box(sidePlaster,x,1.195,-1.993,.025,8.31,.414);
    box(attic,x,6.37,-1.951,.025,2.04,.534);
  }
  const paleZinc=material('#909797',{roughness:.72,metalness:.26,side:T.DoubleSide,envMapIntensity:.35});
  const roofSheet=paleZinc.clone();
  roofSheet.onBeforeCompile=shader=>{
    shader.vertexShader='varying float roofSeam; varying vec3 sheet;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>', '#include <begin_vertex>\n sheet=position; roofSeam=(position.x-.49)/.58;');
    shader.fragmentShader='varying float roofSeam; varying vec3 sheet;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>', `#include <color_fragment>
        float joint=1.0-smoothstep(.008,.015+fwidth(roofSeam),abs(fract(roofSeam+.5)-.5));
        float runoff=sin(sheet.x*34.+sin(sheet.z*5.)*.32)*.017+.024*cos(sheet.x*18.);
        float zinc=sin(floor(roofSeam+.5)*7.07)*.041;
        float gable=step(.94,abs(dot(normalize(vNormal),viewMatrix[0].xyz)));
        float seams=1.-smoothstep(.007,.018+fwidth(sheet.z),abs(fract(sheet.z*2.15)-.5));
        vec3 end=vec3(.238,.127,.089)*(.83-.21*seams+.046*cos(floor(sheet.z*2.15)*4.3));
        diffuseColor.rgb=mix(diffuseColor.rgb*(.96-.42*joint+runoff+zinc),end,gable);`);
  };
  box(paleZinc,5.84,7.435,-4.61,10.72,.092,6.19);
  architecturalRoof(5.84,7.485,-4.61,10.73,6.20,1.61,roofSheet,false);
  box(roofMetal,5.84,7.412,-1.54,10.72,.125,.27);
  box(metal, 5.84, 5.35, -1.85, 10.56, .09, .16);
  const gutterDark=material('#596467',{metalness:.58,roughness:.55,envMapIntensity:.53});
  const gutterEdge=material('#a6a6a2',{metalness:.59,roughness:.49,envMapIntensity:.53});
  const gutterY=7.428, gutterZ=-1.413;
  // Folded ridge, gable flashings and ventilation flues on the zinc roof.
  rod([.445,9.092,-4.61],[11.235,9.092,-4.61],.068,gutterDark);
  for (const x of [.465,11.216]) {
    for(const z of [-1.50,-7.72]) rod([x,7.489,z],[x,9.098,-4.61],.047,gutterEdge);
    box(gutterDark,x,7.462,-4.61,.091,.114,6.26);
  }
  for(const x of [1.73,7.86]) {
    box(gutterDark,x,8.981,-5.27,.55,.49,.65);
    box(gutterEdge,x,9.235,-5.27,.63,.055,.74);
    for(const dx of [-.118,.118]) {
      instance(round,gutterDark,x+dx,9.37,-5.27,.079,.26,.079);
      instance(round,gutterEdge,x+dx,9.51,-5.27,.094,.047,.094);
    }
  }
  for(const [x0,x1] of [[.45,5.79],[5.82,11.23]]) {
    rod([x0,gutterY,gutterZ],[x1,gutterY-.012,gutterZ],.044,gutterDark);
    rod([x0,gutterY+.029,gutterZ+.023],[x1,gutterY+.017,gutterZ+.023],.007,gutterEdge);
  }
  for(const x of [.67,2.25,4.03,5.78,7.64,9.25,11.08]) {
    instance(smoothRound,gutterEdge,x,gutterY-.007,gutterZ,.049,.015,.049,0,0,Math.PI/2);
  }
  const drainMetal=material('#969a95',{metalness:.41,roughness:.62,envMapIntensity:.63});
  const drainRoute=[[.64,7.425,gutterZ],[.64,7.29,gutterZ-.045],[.64,7.15,-1.604],[.64,5.46,-1.604],
    [.65,5.37,-1.553],[.65,5.25,-1.553],[.65,1.08,-1.553],[.65,.91,-1.517],[.65,.12,-1.517]];
  for(let i=1;i<drainRoute.length;i++) {
    rod(drainRoute[i-1],drainRoute[i],.046,drainMetal);
    if(i<drainRoute.length-1) instance(ellipsoid,drainMetal,...drainRoute[i],.046,.046,.046);
  }
  for(const y of [1.32,2.84,4.39,5.96,7.02]) {
    const z=y>5.46?-1.604:-1.553;
    box(gutterEdge,.64,y,z-.088,.043,.023,.132);
    instance(smoothRound,gutterEdge,.64,y,z,.049,.024,.049);
  }
  const sidePipeZ=-4.82;
  const lanePipe=[[11.18,7.40,sidePipeZ],[11.18,7.24,sidePipeZ],[11.13,7.15,sidePipeZ],
    [11.13,5.48,sidePipeZ],[11.23,5.39,sidePipeZ],[11.23,5.24,sidePipeZ],
    [11.14,5.10,sidePipeZ],[11.14,-2.36,sidePipeZ]];
  for(let i=1;i<lanePipe.length;i++) {
    rod(lanePipe[i-1],lanePipe[i],.040,drainMetal);
    if(i<lanePipe.length-1) instance(ellipsoid,drainMetal,...lanePipe[i],.040,.040,.040);
  }
  for(const y of [-1.77,.13,2.54,4.78,6.80]) {
    const x=y>5.35?11.13:11.14;
    box(gutterDark,x-.031,y,sidePipeZ,.070,.020,.027);
    instance(smoothRound,gutterEdge,x,y,sidePipeZ,.043,.022,.043);
  }
  function windowLeaves(x,y,z,w,h,angle,finish,leafCount,openFraction,frameFinish=glazingFrame,recessed=false) {
    const cos=Math.cos(angle), sin=Math.sin(angle);
    const point=(u,v,d)=>[x+u*cos+d*sin,y+v,z+d*cos-u*sin];
    const part=(material,u,v,d,width,height,thickness,color=white)=>
      box(material,...point(u,v,d),width,height,thickness,angle,color);
    const mainBuilding=finish===facadeGlass;
    const roomDepth=mainBuilding?.137:recessed?.155:.038;
    const patioDoor=finish===doorPane;
    // Keep individual flats consistent across all panes and curtain folds.
    const lit=patioDoor || (mainBuilding ? (x<4 && y<2 || x>6 && y>3 && y<4) : Math.sin(x*3.4+y*1.3)>.56);
    part(lit ? litInterior : mainBuilding ? deepInterior : windowDark,0,0,-roomDepth,w-.012,h-.012,.028);
    const leafWidth=(w-.064)/leafCount;
    function hangCurtain(span,fromRight,sheer=false) {
      const fabricHeight=h-.074;
      const columns=Math.max(16,Math.ceil(span/(recessed?.028:.016))), rows=7;
      const start=insideCloth.position.length/3;
      for(let row=0;row<=rows;row++) {
        const level=row/rows;
        for(let column=0;column<=columns;column++) {
          const across=column/columns, u=across*span;
          const line=recessed ? u*(22+4*Math.sin(x))+.91*Math.sin(u*5.4+x)+.23*Math.sin(level*3.1)
            : u*61.4+1.07*Math.sin(u*15.1+x*.73)+.49*Math.sin(level*3.6+x*.9);
          const fold=Math.sin(line);
          const loft=sheer ? -.019+.010*fold : recessed ? -.092+.026*fold : patioDoor ? -.020+.0038*fold : -.019+.013*fold+.0053*Math.sin(u*131.0-level*1.7);
          const foldShade=(mainBuilding ? (y>5?.33:.44)+.16*Math.cos(x*1.7+y*.8) : recessed ? .30+.16*Math.sin(x*2.7+y) : patioDoor ? .34 : .72)+(patioDoor ? .033 : .085)*fold+
            .073*Math.sin(u*6.45+x)*Math.cos(level*4.9);
          const edge=.009*Math.sin(level*5.3+x)*Math.pow(across,4);
          const clothX=-w*.5+.048+u+edge;
          insideCloth.position.push(...point(fromRight?-clothX:clothX,(level-.5)*fabricHeight,loft));
          insideCloth.uv.push(u*.8,level);
          const glow=(.55+.45*Math.sin(level*Math.PI))*(patioDoor ? sheer ? 2.4 : 1.2 : .86);
          insideCloth.light.push(lit ? glow*foldShade : 0);
          if(sheer) insideCloth.color.push(foldShade*.54,foldShade*.66,foldShade*.72);
          else if(patioDoor) insideCloth.color.push(foldShade*.13,foldShade*.18,foldShade*.33);
          else insideCloth.color.push(foldShade*.91,foldShade,foldShade*.94);
          if(row===0||column===0) continue;
          const index=start+row*(columns+1)+column, next=index-columns-1;
          if(fromRight) insideCloth.index.push(next-1,index,next,next-1,index-1,index);
          else insideCloth.index.push(next-1,next,index,next-1,index,index-1);
        }
      }
    }
    hangCurtain((w-.093)*openFraction,recessed && Math.cos(x*.94+y*4.25)<0);
    if(mainBuilding && w>1.5) {
      hangCurtain((w-.093)*.105,Math.cos(x*.94+y*4.25)>=0);
    }
    if(patioDoor) hangCurtain((w-.093)*.46,true,true);
    const sashWidth=recessed?.077:.036, sashDepth=recessed?.083:.049;
    const faceDepth=recessed?-.012:0;
    for(let i=0;i<leafCount;i++) {
      const middle=(i+.5)*leafWidth-(w-.064)*.5;
      const tint=recessed?.44+.49*(.5+.5*Math.sin(x*3.46+y*.34+i*2.83)):1;
      const paneTone=new T.Color().setRGB(tint,tint,tint);
      instance(verticalPane,finish,...point(middle,0,.005),leafWidth-.019,h-.069,1,0,angle,0,paneTone);
    }
    for(const side of [-1,1]) {
      part(frameFinish,side*(w-sashWidth)*.5,0,faceDepth,sashWidth,h,sashDepth);
      part(frameFinish,0,side*(h-sashWidth)*.5,faceDepth,w,sashWidth,sashDepth);
      part(windowRubber,side*(w*.5-sashWidth-.006),0,.017,.007,h-2*sashWidth,.004);
    }
    for(let i=1;i<leafCount;i++) {
      const at=-w*.5+.032+i*leafWidth;
      part(frameFinish,at,0,.011,mainBuilding?.064:recessed?.087:.037,h-.027,recessed?.077:.047);
      if(mainBuilding) {
        part(frameFinish,at-.037,0,.037,.023,h-.10,.043);
        part(windowRubber,at+.013,0,.053,.008,h-.092,.009);
      }
      part(windowRubber,at+(recessed?.044:.019),0,.032,.006,h-.067,.005);
    }
    if(patioDoor) {
      const railY=-h*.5+.047;
      for(const depth of [.026,.047]) part(gutterEdge,0,railY,depth,w-.060,.009,.012);
      part(windowRubber,.029,-.05,.040,.035,.23,.012);
      part(gutterEdge,.029,-.05,.052,.013,.172,.013);
      for(const dy of [-.075,.075]) part(gutterDark,.029,-.05+dy,.047,.020,.023,.022);
    }
  }

  const revealPositions=[], revealColors=[];
  function linedOpening(x,y,z,w,h,angle,clad,setback) {
    const c=Math.cos(angle), s=Math.sin(angle);
    const point=(u,v,d)=>[x+c*u+s*d,y+v,z-s*u+c*d];
    const part=(finish,u,v,d,width,height,thickness,color=white)=>
      box(finish,...point(u,v,d),width,height,thickness,angle,color);
    const half=w/2, rise=h/2, inset=.017;
    const corners=[[-half,-rise],[half,-rise],[half,rise],[-half,rise]];
    const outer=clad?['#8d6256','#a26a5b','#73463a','#a46c5b']:['#bcb7aa','#c5bdae','#837c70','#cfc8ba'];
    const inner=clad?['#564841','#4c322c','#392a26','#50372f']:['#918a7c','#6f685c','#413c35','#756e63'];
    for(let side=0;side<4;side++) {
      const a=corners[side], b=corners[(side+1)%4];
      const back=p=>point(p[0]-Math.sign(p[0])*inset,p[1]-Math.sign(p[1])*inset,-setback);
      const verts=[point(...a,.002),point(...b,.002),back(b),back(a)];
      const rim=new T.Color(outer[side]), deep=new T.Color(inner[side]);
      if(angle) {
        rim.multiplyScalar(.67);
        deep.multiplyScalar(.35);
      }
      for(const index of [0,1,2,0,2,3]) {
        revealPositions.push(...verts[index]);
        const shade=index<2?rim:deep;
        revealColors.push(shade.r,shade.g,shade.b);
      }
    }
    const trim=clad?siding:windowTrim;
    const border=clad?.023:.094, proud=clad?.006:.018;
    for(const sign of [-1,1]) {
      part(trim,sign*(half+border/2),0,proud-.019,border,h+2*border,.038,clad?white:0xe9e5dc);
      part(trim,0,sign*(rise+border/2),proud-.019,w,border,.038,clad?white:(sign>0?0xe4dfd5:0xf2eee6));
    }
    const reach=clad?.065:.092, depth=setback+reach, pitch=.065;
    const sillY=-rise+.004;
    const tilted=transform.rotation.clone().reorder('YXZ').set(pitch,angle,0);
    transform.position.set(...point(0,sillY+pitch*(depth/2-reach),(reach-setback)/2));
    transform.quaternion.setFromEuler(tilted);
    transform.scale.set(w+.046,.021,Math.hypot(depth,depth*pitch));
    transform.updateMatrix();
    store(boxGeo,gutterEdge,clad?'#acaaa5':'#d0cdc3','');
    part(gutterEdge,0,sillY-.019,reach,w+.046,.040,.016,'#b4b1a9');
    part(gutterDark,0,sillY-.039,reach-.010,w+.041,.009,.023);
  }

  function elevation(z,[west,east,floor,ceiling],color,clad,openings) {
    const finish=clad?siding.clone():material(color,{map:plasterMap,roughness:.96,
      envMapIntensity:.36,normalMap:plasterNormal,normalScale:new T.Vector2(.29,.29)});
    finish.color.set(color);
    finish.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 facadePoint;\n'+shader.vertexShader
        .replace('#include <begin_vertex>', '#include <begin_vertex>\n facadePoint=(modelMatrix*vec4(position,1.0)).xyz;')
        .replace('#include <project_vertex>', `#include <project_vertex>
          vMapUv=facadePoint.xy*.94;
          #ifdef USE_NORMALMAP
            vNormalMapUv=vMapUv;
          #endif`);
      shader.uniforms.facadeBays={value:new Float32Array(openings.flatMap(bay=>bay.slice(0,4)))};
      shader.fragmentShader=`varying vec3 facadePoint;
        uniform vec4 facadeBays[${openings.length}];
      `+shader.fragmentShader
        .replace('#include <map_fragment>', `#include <map_fragment>
          vec2 wall=facadePoint.xy;
          float cloud=sin(wall.x*2.7+wall.y*.70)*cos(wall.y*1.1-wall.x*.35);
          float runoff=sin(wall.x*18.6+1.5*sin(5.2*wall.x))+.5*cos(wall.x*32.4);
          float settling=(1.0-smoothstep(.13,1.16,wall.y))*(.48+.18*cloud);
          diffuseColor.rgb*=1.0+.026*cloud-.13*settling;
          float ledgeShade=0.0;
          float mineralWash=0.0;
          for(int i=0;i<${openings.length};i++) {
            vec4 bay=facadeBays[i];
            float across=min(wall.x-bay.x,bay.z-wall.x);
            float below=bay.w-wall.y;
            float ledgeWidth=smoothstep(-.105,.043,across);
            float undersideShade=smoothstep(.096,.144,below)*exp(-max(0.0,below-.136)*23.0);
            ledgeShade=max(ledgeShade,ledgeWidth*undersideShade);
            float stretch=.18+.042*sin(bay.x*3.1)+.030*runoff;
            float shoulder=abs(wall.x-(bay.z-.064)+.020*cloud);
            float streak=(1.0-smoothstep(.009,.17,shoulder))*smoothstep(.10,.18,below)
              *(1.0-smoothstep(.20,.20+stretch,below));
            mineralWash=max(mineralWash,streak*(.60+.36*sin(wall.y*13.0+wall.x*31.0)));
          }
          diffuseColor.rgb*=mix(vec3(1),vec3(.78,.785,.75),mineralWash*.54);
          diffuseColor.rgb*=1.0-${clad?'.21':'.29'}*ledgeShade;
          float eaveDistance=max(.001,${clad?'7.39':'5.335'}-wall.y);
          float eaveOcclusion=atan(${clad?'.32':'.29'}/eaveDistance)*.63662;
          float returnOcclusion=atan(.60/max(.02,wall.x-.58))*.63662;
          ${clad?'':`
            float aggregate=dot(texture2D(map,wall*.45+vec2(.31,.73)).rgb,vec3(.2126,.7152,.0722));
            float lowWall=1.0-smoothstep(2.6,4.0,wall.y);
            diffuseColor.rgb*=mix(vec3(1.012,1.024,1.055),vec3(1.065,1.082,1.21),lowWall)
              *clamp(1.0+2.6*(aggregate-.396),.80,1.14);`}
          ${clad?'':`float shelterWidth=smoothstep(6.76,7.36,wall.x)*(1.0-smoothstep(10.49,10.96,wall.x));
            float belowCanopy=1.0-smoothstep(1.58,2.48,wall.y);
            float shade=shelterWidth*belowCanopy;
            float contact=1.0-smoothstep(.035,.21,wall.y);
            diffuseColor.rgb*=1.0-.17*contact;`}
          ${clad?`float seamField=wall.x*2.38;
            float joint=1.0-smoothstep(.007,.017+fwidth(seamField),abs(fract(seamField+.5)-.5));
            float tint=sin(floor(seamField+.5)*2.39996)*.029;
            diffuseColor.rgb*=1.0+tint-.13*joint-.012*runoff;`:''}`);
      shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        reflectedLight.indirectDiffuse*=max(.10,1.-.88*eaveOcclusion-.31*returnOcclusion);
        reflectedLight.indirectSpecular*=1.-.70*eaveOcclusion;
        reflectedLight.directDiffuse*=1.-.30*eaveOcclusion;`);
      if(!clad) {
        shader.uniforms.skylightMap={value:skylightMap};
        shader.uniforms.lamplight=lamplight;
        shader.fragmentShader='uniform sampler2D skylightMap; uniform float lamplight;\n'+shader.fragmentShader.replace(
          '#include <lights_fragment_end>', `#include <lights_fragment_end>
          vec2 wallUV=clamp((facadePoint.xy-vec2(.6411,-.445))/vec2(10.4364,5.78),0.0,1.0);
          float skyAccess=texture2D(skylightMap,vec2(wallUV.x,(147.0+144.0*wallUV.y)/292.0)).r;
          float inside=smoothstep(7.10,7.77,wall.x);
          float overhang=shade*(.67+.33*inside);
          float groundBounce=(1.0-smoothstep(.18,.83,wall.y))*(.15+.30*(1.0-inside));
          vec3 diffuseSky=mix(vec3(1.0),vec3(.18,.20,.23)+groundBounce*vec3(1.15,.85,.58),overhang);
          float rearPocket=smoothstep(9.08,9.71,wall.x)*(1.0-smoothstep(10.49,10.96,wall.x))
            *smoothstep(.15,.43,wall.y)*(1.0-smoothstep(1.57,1.97,wall.y));
          diffuseSky*=1.0-.27*rearPocket;
          reflectedLight.indirectDiffuse*=skyAccess*diffuseSky;
          reflectedLight.directDiffuse*=(1.0-.66*overhang)*(1.0-.23*rearPocket);
          reflectedLight.indirectSpecular*=1.0-.71*overhang;`)
          .replace('#include <opaque_fragment>', `#include <opaque_fragment>
            vec2 toPorch=wall-vec2(8.42,1.33);
            float spill=max(0.,1.-.17*dot(toPorch,toPorch))*overhang;
            gl_FragColor.rgb+=lamplight*vec3(.20,.096,.036)*spill*spill;`);
      }
    };
    finish.customProgramCacheKey=()=>`garden-elevation-${clad}-${openings.length}`;
    const points=[],uv=[];
    function patch(left,bottom,right,top) {
      if(right<=left) return;
      const corners=[[left,bottom],[right,bottom],[right,top],[left,top]];
      for(const index of [0,1,2,0,2,3]) {
        const [u,v]=corners[index];
        points.push(u,v,z+.108);
        uv.push(u,v);
      }
    }
    const heights=[...new Set([floor,ceiling,...openings.flatMap(([,top,,bottom])=>[top,bottom])])].sort((a,b)=>a-b);
    for(let i=1;i<heights.length;i++) {
      const bottom=heights[i-1],top=heights[i];
      let edge=west;
      for(const [left,head,right,sill] of openings) {
        if(bottom<sill || top>head) continue;
        patch(edge,bottom,left,top);
        edge=right;
      }
      patch(edge,bottom,east,top);
    }
    const face=new T.BufferGeometry();
    face.setAttribute('position',new T.Float32BufferAttribute(points,3));
    face.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    face.computeVertexNormals();
    const rendered=new T.Mesh(face,finish);
    rendered.castShadow=rendered.receiveShadow=true;
    scene.add(rendered);
    for(const [left,head,right,sill,rails,glassCount,curtains] of openings) {
      const width=right-left,height=head-sill,middle=(right+left)/2,centerY=(head+sill)/2;
      const front=z+.108, setback=clad?.28:.25;
      linedOpening(middle,centerY,front,width,height,0,clad,setback);
      windowLeaves(middle,centerY,front-setback,width-.025,height-.025,0,facadeGlass,glassCount,curtains,casement,true);
      const railDepth=front-.073;
      for(const y of rails) {
        rod([left+.011,y,railDepth],[right-.011,y,railDepth],.011,gutterDark);
        for(const x of [left+.016,right-.016]) box(casement,x,y,railDepth,.030,.038,.047);
      }
    }
  }
  box(gutterDark,5.84,7.358,-1.594,10.73,.026,.33);
  elevation(-1.795,[.6362,11.0825,5.35,7.39],'#ae594a',true,[
    [2.645,7.0657,6.1523,5.6755,[6.1367,5.9536,5.7705],3,.61],
    [8.8287,6.8894,9.6432,5.5806,[6.0078,5.8451,5.6755],2,.91],
  ]);
  for(const [x,z,h] of [[2.10,-4.41,.84],[5.07,-5.22,.53],[9.25,-5.17,.32]]) {
    box(plaster,x,8.18+h*.5,z,.44,h,.44);
    box(roofMetal,x,8.19+h,z,.52,.057,.52);
  }
  const soffit=material('#726a5c',{roughness:.94});
  box(windowTrim,5.84,5.303,-1.692,10.63,.118,.414,0,0xd3cfc5);
  box(gutterDark,5.84,5.365,-1.485,10.65,.018,.036);
  box(gutterEdge,5.84,5.391,-1.470,10.68,.041,.018);
  box(soffit,5.84,5.239,-1.697,10.63,.014,.417);
  box(roofMetal,5.84,5.405,-1.697,10.68,.016,.472);
  box(windowTrim,11.085,5.303,-4.58,.139,.118,5.76,0,0xd3cfc5);
  box(gutterDark,11.158,5.365,-4.58,.020,.018,5.77);
  box(gutterEdge,11.173,5.391,-4.58,.018,.041,5.79);
  box(roofMetal,11.089,5.405,-4.58,.185,.016,5.79);
  elevation(-1.903,[.6411,11.0775,-.445,5.335],'#e2d9cc',false,[
    [1.3965,4.7967,3.5158,2.8133,[3.3517,3.176,2.9947],2,.36],
    [1.47,1.82,3.36,.17,[.64,.48,.32],2,.72],
    [6.9013,4.7173,8.6925,2.904,[3.4027,3.244,3.0853],3,.53],
  ]);

  const sillLeaf=material('#768477',{roughness:.89,envMapIntensity:.22});
  const sillPots=material('#777a71',{roughness:.91});
  function sillPlant(x,y,z,r,phase) {
    instance(smoothRound,sillPots,x,y+r*.49,z,r*.65,r*.98,r*.55);
    for(let i=0;i<7;i++) {
      const angle=phase+i*2.4, rise=.6+.48*Math.sin(i*1.12+phase);
      const width=r*(.45+.13*Math.cos(i));
      instance(ellipsoid,sillLeaf,x+Math.sin(angle)*r*.58,y+r*(1.15+rise*.42),z+Math.cos(angle)*r*.30,
        width,r*(.42+.18*rise),width*.35,.27*Math.cos(angle),angle,.75*Math.sin(angle),
        i%3===0?'#d3d5bf':'#8fa28e');
    }
  }
  sillPlant(7.21,2.964,-1.827,.114,.4);
  sillPlant(8.43,2.965,-1.827,.085,1.8);
  box(sillPots,7.88,2.99,-1.83,.24,.051,.098,0,'#a3926b');
  box(casement,4.87,5.75,-1.695,.29,.037,.13);
  for(const x of [4.76,4.98]) box(casement,x,5.97,-1.695,.018,.43,.018);
  instance(smoothRound,sillPots,4.87,6.20,-1.695,.147,.036,.087);
  instance(ellipsoid,sillPots,4.87,6.225,-1.695,.14,.063,.078,0,0,0,'#c7b78a');

  function glazed(x,y,z,w,h,finish=windowGlass,folds=.62,frameFinish=glazingFrame) {
    const patio=finish===doorPane;
    box(revealFinish,x,y,z-.037,w+.15,h+.12,.091,0,patio?'#bdb9ac':white);
    windowLeaves(x,y,z+.064,w,h,0,finish,2,folds,frameFinish);
    box(windowTrim,x,y-h/2-.039,z+.08,w+.24,.072,.190,0,patio?'#888b80':white);
    box(metal,x,y-h/2,z+.080,w+.13,.019,.158,0,patio?'#acaaa2':white);
    if(y>1.3 && h>1.0){
      for(const dy of [.09,.27,.39]) box(metal,x,y-h/2+dy,z+.145,w+.071,.013,.018);
      for(const dx of [-.42,.42]) box(metal,x+dx*w,y-h/2+.226,z+.145,.016,.40,.02);
    }
  }
  glazed(8.35,1.10,-1.79,1.80,2.15,doorPane,.49);
  for(const [z,y,w,h] of sideBays) {
    const clad=y>5, setback=clad?.19:.14;
    linedOpening(returnRight,y,z,w,h,Math.PI/2,clad,setback);
    windowLeaves(returnRight-setback,y,z,w-.025,h-.025,Math.PI/2,facadeGlass,clad?2:1,clad?.43:.61,casement,true);
    const railX=returnRight-.062, railHalfWidth=w/2-.011;
    for(const height of [.12,.26,.38]) {
      const railY=y-h/2+height;
      rod([railX,railY,z-railHalfWidth],[railX,railY,z+railHalfWidth],.009,gutterDark);
      for(const end of [-1,1]) box(casement,railX,railY,z+end*(w/2-.014),.047,.031,.034);
    }
  }
  const revealGeometry=new T.BufferGeometry();
  revealGeometry.setAttribute('position',new T.Float32BufferAttribute(revealPositions,3));
  revealGeometry.setAttribute('color',new T.Float32BufferAttribute(revealColors,3));
  revealGeometry.computeVertexNormals();
  const reveals=new T.Mesh(revealGeometry,material('#ffffff',{vertexColors:true,roughness:.93}));
  reveals.castShadow=reveals.receiveShadow=true;
  scene.add(reveals);
  const laneEvergreen=thicket.clone();
  laneEvergreen.color.set('#53604d');
  laneEvergreen.roughness=.97;
  laneEvergreen.alphaTest=.31;
  const laneGrowth=randomSequence(488079);
  const evergreenX=11.83, evergreenZ=-3.24, evergreenHeight=3.67;
  const evergreenBase=lowerLaneHeight(evergreenX,evergreenZ);
  const evergreenTip=[evergreenX+.10,evergreenBase+evergreenHeight,evergreenZ-.13];
  rod([evergreenX,evergreenBase-.055,evergreenZ],evergreenTip,.027,twig);
  for(let tier=0;tier<19;tier++) {
    const level=.141+.863*tier/19;
    const reach=.76*(1-level)**.61*(.74+.28*Math.sin(tier*1.83)+.19*laneGrowth());
    const trunkX=evergreenX+.10*level, trunkY=evergreenBase+evergreenHeight*level, trunkZ=evergreenZ-.13*level;
    for(let arm=0;arm<8;arm++) {
      const direction=arm*2.39996+tier*.83, extent=reach*(.52+.46*laneGrowth());
      const dx=Math.cos(direction)*extent, dz=Math.sin(direction)*extent;
      const y=trunkY+.18*laneGrowth()-.048;
      if(arm%3===0) rod([trunkX,trunkY,trunkZ],[trunkX+dx,y,trunkZ+dz],.0045,twig);
      for(let spray=0;spray<3;spray++) {
        const distance=.46+.53*laneGrowth(), light=.73+.40*laneGrowth();
        tint.setRGB(light*.88,light*.96,light*.82);
        instance(thickets[1],laneEvergreen,trunkX+dx*distance,y+.095*laneGrowth(),trunkZ+dz*distance,
          .104+extent*.67,.13+(.12+.17*laneGrowth())*(1-level),.098+extent*.52,
          (laneGrowth()-.5)*.8,direction+(laneGrowth()-.5)*.74,(laneGrowth()-.50)*.69,tint);
      }
    }
  }
  const westGrowth=randomSequence(4880137);
  for(const [x,z,height,span] of [[-4.8,5.86,7.22,1.66],[-5.8,4.09,6.48,1.85],[-3.9,6.75,5.92,1.23]]) {
    const floor=lowerLaneHeight(x,z);
    for(let tier=0;tier<12;tier++) {
      const t=.19+.78*tier/11;
      const radius=span*(1-t*t)*(.89+.16*westGrowth());
      for(let arm=0;arm<9;arm++) {
        const az=tier*1.73+arm*2.39996+.35*westGrowth();
        const distance=radius*(.29+.70*westGrowth());
        const size=.49+radius*.67;
        const light=.072+.082*westGrowth();
        tint.setRGB(light*.88,light*.96,light*.82);
        instance(thickets[1],laneEvergreen,x+Math.cos(az)*distance,floor+t*height+.35*westGrowth(),
          z+Math.sin(az)*distance,size,size*(.58+.29*westGrowth()),size,
          westGrowth()*.46,az,(westGrowth()-.5)*.62,tint);
      }
    }
  }
  const streetGrowth=randomSequence(182606);
  for(const [x,z,rise,radius] of [[11.7,-35.7,3.8,1.52],[16.4,-37.9,5.1,1.86],
    [20.8,-39.4,4.0,1.91],[25.7,-36.4,4.7,1.82],[29.6,-40.2,5.3,1.61],[33.5,-37.5,4.0,1.54]]) {
    const base=lowerLaneHeight(x,z);
    rod([x,base-.12,z],[x+.19,base+rise*.83,z-.11],.132,wood);
    for(let i=0;i<30;i++) {
      const t=streetGrowth(), a=i*2.39996, extent=radius*Math.sqrt(t);
      const size=.6+.48*streetGrowth();
      const tone=.25+.18*streetGrowth();
      tint.setRGB(tone*.91,tone,tone*.83);
      instance(thickets[1],laneEvergreen,x+Math.cos(a)*extent,base+rise*(.42+.56*streetGrowth()),
        z+Math.sin(a)*extent,size,size*.78,size,.49,a,.34,tint);
    }
  }
  const stucco = material('#4e463e',{map:stoneMap,normalMap:plasterNormal,normalScale:new T.Vector2(.40,.40),roughness:.94});
  physicalSurfaceUV(stucco,.88);
  const tile = material('#74493d',{roughness:.91,envMapIntensity:.35});
  const westSashes = material('#e7e5df',{roughness:.64,envMapIntensity:.32});
  const houses = [
    [27.9,-8.65,7.28,7.58,4.93,plaster,tile],
    [37.4,-12.1,8.16,7.62,4.76,stucco,tile],
    [46.7,-16.9,7.5,7.21,4.66,stucco,roofMetal],
    [-15,-8.7,6.4,4.2,4.7,stucco,tile],
  ];
  for (const [x,z,width,depth,eave,finish,roofFinish] of houses) {
    const foundation=lowerLaneHeight(x,z)-.63;
    box(finish,x,(eave+foundation)/2,z,width,eave-foundation,depth);
    architecturalRoof(x,eave,z,width+.20,depth+.22,1.28,roofFinish,false);
    for(let i=0;i<3;i++) {
      const wx=x+(i-1)*width*.29;
      for(let h=-.34;h<eave-.51;h+=1.70) glazed(wx,h,z+depth/2+.065,.72,1.02);
    }
  }
  const westAngle=.13, wx=Math.cos(westAngle), wz=Math.sin(westAngle);
  const westPoint=(x,y,z)=>[.58+wx*(x-.58)+wz*z,y,-1.17-wz*(x-.58)+wx*z];
  const westBox=(m,x,y,z,w,h,d)=>box(m,...westPoint(x,y,z),w,h,d,westAngle);
  const westRod=(x0,y0,z0,x1,y1,z1,r,m)=>rod(westPoint(x0,y0,z0),westPoint(x1,y1,z1),r,m);
  const westLeft=-12.05,westRight=.58,westMiddle=(westLeft+westRight)/2,westWidth=westRight-westLeft;
  const westTop=7.63, westDepth=6.52;
  const westFinish=material('#aa978c',{map:westRender,roughness:.98,envMapIntensity:.35});
  westFinish.onBeforeCompile=shader=>{
    shader.vertexShader='varying float westReturn;\n'+shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      vec3 world=(instanceMatrix*vec4(position,1.0)).xyz;
      float westX=.58+dot(world.xz-vec2(.58,-1.17),vec2(${wx},${-wz}));
      float returnEnd=step(.51,westX)*step(.9,normal.x);
      float depth=dot(world.xz-vec2(.58,-1.17),vec2(${wz},${wx}));
      westX+=returnEnd*(depth-1.6);
      westReturn=returnEnd;
      vMapUv=vec2((westX-(${westLeft.toFixed(2)}))/${westWidth.toFixed(2)},(world.y+2.95)/${(westTop+2.95).toFixed(2)});`);
    shader.fragmentShader='varying float westReturn;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse*=mix(vec3(1.),vec3(2.15,1.98,1.87),westReturn);`);
  };
  westBox(westFinish,westMiddle,(westTop-2.95)/2,-(westDepth+.40)/2,westWidth,westTop+2.95,westDepth-.40);
  const bays=[[-10.56,1.40],[-8.37,1.28],[-6.78,1.26],[-4.12,1.51],[-1.37,1.66]];
  const floors=[[-2.08,-.79],[.23,1.51],[2.86,4.15],[5.49,6.81]];
  let ledge=-2.95;
  for(let row=0;row<floors.length;row++) {
    const [sill,head]=floors[row],center=(sill+head)/2,h=head-sill;
    westBox(westFinish,westMiddle,(sill+ledge)/2,-.20,westWidth,sill-ledge,.40);
    let from=westLeft;
    for(let col=0;col<bays.length;col++) {
      const [x,w]=bays[col],left=x-w/2,right=x+w/2;
      westBox(westFinish,(left+from)/2,center,-.20,left-from,h,.40);
      windowLeaves(...westPoint(x,center,-.127),w,h,westAngle,windowGlass,col<2?2:3,
        .15+.31*(.5+.5*Math.sin(row*3.7+col*1.83)),westSashes,true);
      westBox(westSashes,x,sill-.022,.04,w+.105,.060,.16);
      from=right;
    }
    westBox(westFinish,(westRight+from)/2,center,-.20,westRight-from,h,.40);
    ledge=head;
  }
  westBox(westFinish,westMiddle,(westTop+ledge)/2,-.20,westWidth,westTop-ledge,.40);
  westBox(gutterDark,westMiddle,westTop+.039,-westDepth/2,westWidth+.19,.078,westDepth+.18);
  const roofAngle=Math.atan2(1.14,westDepth/2), roofRotation=transform.rotation.clone().reorder('YXZ');
  function westRoofPanel(finish,x,y,z,width,height,depth,pitch) {
    transform.position.set(...westPoint(x,y,z));
    transform.quaternion.setFromEuler(roofRotation.set(pitch,westAngle,0));
    transform.scale.set(width,height,depth);
    transform.updateMatrix();
    store(boxGeo,finish,white,'');
  }
  for(const side of [-1,1]) {
    westRoofPanel(tile,westMiddle,westTop+.65,-westDepth/2+side*westDepth/4,
      westWidth+.19,.095,Math.hypot(westDepth/2,1.14)+.13,side*roofAngle);
  }
  const roofGlass=material('#9ca9ad',{roughness:.42,metalness:.28});
  for(const [x,w] of [[-2.85,1.44],[-1.28,1.30]]) {
    westRoofPanel(gutterDark,x,8.225,-1.43,w+.10,.074,1.94,roofAngle);
    westRoofPanel(roofGlass,x,8.269,-1.43,w,.038,1.85,roofAngle);
    westRoofPanel(gutterEdge,x,8.293,-1.43,.040,.021,1.87,roofAngle);
  }
  const balconyMetal=material('#504945',{roughness:.79,metalness:.23});
  for(const y of [.05,2.68,5.31]) {
    const left=-11.76,right=-6.00,span=right-left;
    westBox(concrete,(left+right)/2,y-.09,.37,span,.18,.84);
    for(const dy of [.20,.40,.63]) {
      westBox(wood,(left+right)/2,y+dy,.755,span,.084,.042);
      westRod(right,y+dy,.76,right,y+dy,-.03,.014,balconyMetal);
    }
    for(let i=0;i<5;i++) {
      const x=left+span*i/4;
      westRod(x,y,.76,x,y+.74,.76,.019,balconyMetal);
      if(i===1||i===3) {
        westBox(wood,x,y+.28,.62,.65,.16,.22);
        instance(thickets[1],thicket,...westPoint(x,y+.38,.64),.33,.10,.14,.65,i*.83,.18,'#8e816b','balconyPlants');
      }
    }
  }
  const chimneyWash=material('#e2e1d8',{map:plasterMap,roughness:.94});
  for(const [x,z,rise,w] of [[-6.15,-1.49,1.64,.65],[-5.20,-1.52,1.52,.68],[.07,-3.05,1.72,.96]]) {
    westBox(chimneyWash,x,8.00+rise/2,z,w,rise,.53);
    westBox(gutterDark,x,8.03+rise,z,w+.077,.052,.60);
    westBox(paleZinc,x,8.065+rise,z,w+.085,.023,.61);
  }
  const interiorFabric=new T.BufferGeometry();
  interiorFabric.setAttribute('position',new T.Float32BufferAttribute(insideCloth.position,3));
  interiorFabric.setAttribute('uv',new T.Float32BufferAttribute(insideCloth.uv,2));
  interiorFabric.setAttribute('color',new T.Float32BufferAttribute(insideCloth.color,3));
  interiorFabric.setAttribute('curtainLight',new T.Float32BufferAttribute(insideCloth.light,1));
  interiorFabric.setIndex(insideCloth.index);
  interiorFabric.computeVertexNormals();
  scene.add(new T.Mesh(interiorFabric,windowVeil));

  await yieldBuild();
  const wellRim=material('#817e73',{map:plasterMap,normalMap:plasterNormal,normalScale:new T.Vector2(.29,.29),roughness:.94});
  physicalSurfaceUV(wellRim,1.08);
  const paneFrame=material('#b9bdb4',{metalness:.34,roughness:.48,envMapIntensity:.60});
  const edgeSeal=material('#494e43',{roughness:.76,envMapIntensity:.32});
  const wellLining=material('#7c8f76',{map:plasterMap,normalMap:plasterNormal,normalScale:new T.Vector2(.38,.38),envMapIntensity:.33});
  const wellFloor=material('#676658',{map:mulchMap,normalMap:mulchNormal,normalScale:new T.Vector2(.40,.40),envMapIntensity:.28});
  const pitch=Math.atan(wellGlassSlope);
  const curbSlope=.034;
  const curbPitch=Math.atan(curbSlope);
  const curbHeight=z=>.348-curbSlope*(z-wellBack);
  const curbCenter=curbHeight(wellCenter);
  const flashing=material('#a1a1a0',{map:plasterMap,metalness:.27,roughness:.65,envMapIntensity:.46});
  physicalSurfaceUV(flashing,.88);
  for(const z of [wellBack,wellFront]) {
    const top=paneHeight(z)-.037;
    box(wellRim,wellMid,(top-.49)*.5,z,wellWidth+.03,top+.49,.122);
    box(flashing,wellMid,top-.075,z,wellWidth+.061,.144,.146);
    box(wellLining,wellMid,(top-.47)*.5,z+(z===wellBack?.066:-.066),wellWidth-.08,top+.47,.028);
  }
  for(const x of [wellLeft,wellRight]) {
    const outside=x===wellRight?1:-1;
    instance(boxGeo,wellRim,x+.042*outside,curbCenter-.38,wellCenter,.248,.76,wellDepth+.04,curbPitch);
    instance(boxGeo,flashing,x+.041*outside,curbCenter-.003,wellCenter,.259,.022,wellDepth+.054,curbPitch);
    instance(boxGeo,flashing,x,paneHeight(wellCenter)-.100,wellCenter,.098,.164,wellDepth*1.003,pitch);
    instance(boxGeo,paneFrame,x,paneHeight(wellCenter)-.036,wellCenter,.119,.043,wellDepth/Math.cos(pitch),pitch);
  }
  box(wellFloor,wellMid,-.455,wellCenter,wellWidth-.11,.048,wellDepth-.13);
  const mineralResidue = material('#766b55',{map:stoneMap,roughness:.94});
  for(let i=0;i<wellSections;i++){
    const span=wellBayWidth, x=wellLeft+(i+.5)*span, edge=x-span/2;
    box(wellLining,x,-.34,wellBack+.21,span-.065,.27,.12);
    box(mineralResidue,x,-.421,wellFront-.16,span-.089,.025,.201,0, ['#a59d8f','#858779','#9fa396'][i%3]);
    box(wellLining,edge,-.213,wellCenter,.048,.39,wellDepth-.15);
    instance(boxGeo,paneFrame,edge,paneHeight(wellCenter)-.067,wellCenter,.038,.108,wellDepth-.12,pitch,0,0,'#737b71');
    for(const z of [wellBack+.043,wellCenter,wellFront-.042]) {
      box(paneFrame,edge,paneHeight(z)-.013,z,.055,.029,.065);
      instance(round,gutterEdge,edge,paneHeight(z)+.014,z,.005,.006,.005);
    }
  }
  const glazing=material('#bdc7ba',{
    transparent:true,metalness:.04,roughness:.17,envMap:environment,envMapIntensity:.66,
    depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
  });
  const pane=new T.PlaneGeometry(1,1);
  pane.rotateX(-Math.PI/2);
  glazing.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 panePoint; varying vec3 wellPoint;\n'+shader.vertexShader.replace(
      '#include <project_vertex>', `#include <project_vertex>
        panePoint=position.xz+.5;
        wellPoint=(modelMatrix*instanceMatrix*vec4(transformed,1.0)).xyz;`);
    shader.fragmentShader='varying vec2 panePoint; varying vec3 wellPoint;\n'+shader.fragmentShader
      .replace('#include <normal_fragment_begin>', `#include <normal_fragment_begin>
        float grazing=1.0-clamp(abs(dot(normal,normalize(vViewPosition))),0.0,1.0);
        float drain=sin(wellPoint.x*31.0+sin(wellPoint.x*8.6)+.19*wellPoint.z);
        float deposit=smoothstep(.86,1.0,panePoint.y)*(.24+.54*smoothstep(.20,.93,drain));
        diffuseColor.a=.29+.52*pow(grazing,2.4)+.14*deposit;`)
      .replace('#include <opaque_fragment>', `
        vec3 ray=reflect(normalize(wellPoint-cameraPosition),inverseTransformDirection(normal,viewMatrix));
        vec2 wallHit=wellPoint.xy+ray.xy*max(0.0,wellPoint.z+1.79)/max(.10,-ray.z);
        float facesWall=smoothstep(.04,.18,-ray.z)*(1.0-smoothstep(5.1,7.4,wallHit.y));
        vec2 windowEdge=min(wallHit-vec2(1.47,.17),vec2(3.36,1.82)-wallHit);
        float opening=smoothstep(-.085,.085,min(windowEdge.x,windowEdge.y));
        float corner=smoothstep(.49,.74,wallHit.x);
        vec3 wall=mix(vec3(.255,.285,.272),vec3(.71,.74,.68),corner);
        wall=mix(wall,vec3(.090,.123,.105),opening);
        float luma=dot(outgoingLight,vec3(.2126,.7152,.0722));
        vec3 sky=mix(vec3(luma),outgoingLight,.33)*.76;
        outgoingLight=mix(sky,wall,.61*facesWall)+vec3(.058,.093,.076);
        outgoingLight+=deposit*vec3(.15,.14,.12);
        #include <opaque_fragment>`);
  };
  const span=wellBayWidth;
  for(let i=0;i<wellSections;i++) {
    const edge=wellLeft+i*span;
    instance(pane,glazing,edge+span*.5,paneHeight(wellCenter),wellCenter,
      span-.026,1,wellDepth/Math.cos(pitch)-.021,pitch,0,0,i===0?'#ccd9c4':'#d3ded5');
    instance(boxGeo,paneFrame,edge,paneHeight(wellCenter)+.018,wellCenter,.049,.030,wellDepth/Math.cos(pitch),pitch);
    instance(boxGeo,edgeSeal,edge,paneHeight(wellCenter)+.001,wellCenter,.068,.015,wellDepth/Math.cos(pitch),pitch);
  }
  for(const z of [wellBack,wellFront]) {
    box(paneFrame,wellMid,paneHeight(z)+.022,z,wellWidth+.047,.024,.038);
    rod([wellLeft,paneHeight(z)-.011,z-.016],[wellRight,paneHeight(z)-.011,z-.016],.007,edgeSeal);
  }
  instance(boxGeo,edgeSeal,wellRight,paneHeight(wellCenter)+.001,wellCenter,.071,.015,wellDepth/Math.cos(pitch),pitch);
  instance(boxGeo,paneFrame,wellRight,paneHeight(wellCenter)+.018,wellCenter,.049,.030,wellDepth/Math.cos(pitch),pitch);

  function canopyPoint(u,v,y) {
    const across=(u-1)*canopyWidth, depth=(v-1)*canopyDepth;
    return [canopyCorner[0]+across*gazeboCos+depth*gazeboSin,y,canopyCorner[1]-across*gazeboSin+depth*gazeboCos];
  }
  const bounds=[[0,0],[1,0],[1,1],[0,1]].map(([u,v])=>canopyPoint(u,v,eaveY));
  const crown=[[.27,.33],[.68,.33],[.68,.65],[.27,.65]].map(([u,v])=>canopyPoint(u,v,2.457));
  const capRim=[[.268,.327],[.682,.327],[.682,.653],[.268,.653]].map(([u,v])=>canopyPoint(u,v,2.462));
  const capRidge=[[.35,.465],[.59,.465],[.59,.572],[.35,.572]].map(([u,v])=>canopyPoint(u,v,2.585));
  const roofFabric={position:[],uv:[],color:[],index:[]};
  const hangingFabric={position:[],uv:[],color:[],index:[]};
  function clothGrid(batch,columns,rows,sample) {
    const start=batch.position.length/3;
    for(let row=0; row<=rows; row++) for(let col=0; col<=columns; col++) {
      const u=col/columns,v=row/rows;
      const [point,tone,s=u,t=v]=sample(u,v);
      batch.position.push(...point);
      batch.color.push(tone,tone,tone);
      batch.uv.push(s,t);
      if(row&&col) {
        const d=start+row*(columns+1)+col,a=d-columns-2;
        batch.index.push(a,a+1,d,a,d,d-1);
      }
    }
  }
  function clothGeometry(batch) {
    const geometry=new T.BufferGeometry();
    for(const name of ['position','uv','color']) {
      geometry.setAttribute(name,new T.Float32BufferAttribute(batch[name],name==='uv'?2:3));
    }
    geometry.setIndex(batch.index);
    geometry.computeVertexNormals();
    return geometry;
  }
  function ventSeam(u,side) {
    return Math.sin(Math.PI*u)*(.0055*Math.sin(13*u+.8*side)-.004*Math.sin(5.3*u+side)-.002);
  }
  function eaveLift(u,side) {
    return .011*Math.sin(Math.PI*u)*(.45+.55*Math.cos(2.5*Math.PI*u+.2*side));
  }
  function roofPatch(a,b,c,d,side,ventSide) {
    clothGrid(roofFabric,32,side===4?5:12,(u,v)=>{
      const point=a.map((value,i)=>T.MathUtils.lerp(T.MathUtils.lerp(value,b[i],u),T.MathUtils.lerp(d[i],c[i],u),v));
      const span=Math.sin(Math.PI*u), slope=Math.sin(Math.PI*v);
      const tension=Math.exp(-9*Math.min(u,1-u));
      const top=side===4;
      if(ventSide!==undefined) point[1]+=ventSeam(u,ventSide)*(top?(1-v)**3:v**5);
      // The roof cloth stretches between the raised hip rails. Each side
      // bows into a shallow catenary, with a folded return at the eave.
      const railDistance=Math.min(u,1-u);
      const hipRoll=Math.exp(-railDistance*32);
      const eaveReturn=Math.exp(-(((v-.054)/.052)**2));
      point[1]-=span*(top?.006:.054)*slope;
      point[1]+=(top?.004:.021)*hipRoll*slope;
      if(!top) point[1]+=.019*eaveReturn*span;
      const hip=Math.min(u,1-u);
      const drag=(hip-.12*v-.033*Math.sin(v*4+side))/.057;
      const crease=slope*Math.exp(-4.3*hip)*drag*Math.exp(-drag*drag);
      point[1]+=(top?.004:.024)*crease;
      point[1]+=slope*(.0019+.004*tension)*Math.sin(22*u+3.1*v+.8*side);
      const ridge=1-v;
      const along=.5+.5*Math.cos(u*21+.8*side);
      const pucker=Math.exp(-((ridge-.043-.035*along)**2)/.0018)*along;
      point[1]-=(top?.0018:.0065)*pucker*span;
      if(!top) point[1]+=eaveLift(u,side)*(1-v)**6;
      const hipShade=Math.exp(-(((railDistance-.032)/.018)**2));
      const tensionLines=Math.sin(38*u+2.6*v+side)*Math.exp(-railDistance*14)*slope;
      const shade=1-(top?0:.23*(1-v)**12*span)-.020*slope*Math.cos(u*8.6+.5*side)-.030*pucker*span
        +(top?.016:.068)*(hipRoll-.9*hipShade)*slope+.03*tensionLines+.036*eaveReturn*span;
      return [point,shade];
    });
  }
  for(const [i,a] of bounds.entries()) {
    const j=(i+1)%4,b=bounds[j];
    roofPatch(a,b,crown[j],crown[i],i,i);
    clothGrid(roofFabric,32,1,(u,v)=>{
      const point=crown[i].map((x,axis)=>T.MathUtils.lerp(T.MathUtils.lerp(x,crown[j][axis],u),
        T.MathUtils.lerp(capRim[i][axis],capRim[j][axis],u),v));
      point[1]+=ventSeam(u,i);
      return [point,.88,u,.96];
    });
    roofPatch(capRim[i],capRim[j],capRidge[j],capRidge[i],4,i);
    const length=Math.hypot(b[0]-a[0],b[2]-a[2]);
    clothGrid(hangingFabric,44,12,(u,fall)=>{
      const span=Math.sin(Math.PI*u);
      const belly=Math.sin(Math.PI*fall);
      const corner=Math.exp(-22*Math.min(u,1-u));
      const wrinkle=corner*Math.sin(13*fall+3.1*Math.sin(u*23-.4*i))*(.006+.0025*Math.cos(u*32));
      const slack=span*(.012+.009*Math.sin(u*9+.6*i));
      const set=Math.exp(-((fall-.39-.11*Math.sin(u*8.3+i))**2)/.052);
      const roll=.009+.003*belly-.005*set*Math.sin(7.5*u+.9*i)+wrinkle;
      const tension=fall-.17-.78*Math.min(u,1-u);
      const drag=tension*Math.exp(-9*tension*tension)*(.4+.6*Math.cos(8.7*u+i));
      const piping=.0035*Math.exp(-((fall-.10)**2)/.009);
      const near=u<.5?u:1-u;
      const grab=Math.exp(-near*6.2);
      const pleat=(fall-.22-.10*Math.sin(near*10+.18*i)-1.9*near)/.17;
      const rib=grab*pleat*Math.exp(-pleat*pleat);
      const creaseHeight=.32+.50*span+.07*Math.sin(11*u+.4*i);
      const crossFold=(fall-creaseHeight)/.23;
      const sweep=crossFold*Math.exp(-crossFold*crossFold);
      const pocketLine=fall-.11-1.42*near+.06*Math.sin(near*13+i);
      const pocket=pocketLine*Math.exp(-14*pocketLine*pocketLine)*Math.exp(-2.2*near);
      const belowSeam=T.MathUtils.smoothstep(fall,0,.19);
      const offset=belowSeam*(roll+.55*piping+.026*rib+.009*sweep+.022*drag+.046*pocket);
      const point=[T.MathUtils.lerp(a[0],b[0],u)+(b[2]-a[2])*offset/length,
        eaveY+eaveLift(u,i)*(1-fall)**3-slack*belowSeam-fall*(.141+.011*Math.sin(u*7.9+.3*i)),
        T.MathUtils.lerp(a[2],b[2],u)-(b[0]-a[0])*offset/length];
      const stitched=(fall-.25-.032*Math.sin(9*u+i))/.079;
      const seamTone=.075*Math.exp(-stitched*stitched);
      const shade=.98-.17*Math.exp(-((fall-.055)**2)/.015)-.13*fall**13
        +.022*Math.sin(10*u+4*fall+i)+.16*rib+.075*sweep+.48*pocket-seamTone;
      return [point,shade,u,fall*.17];
    });
    const insetX=-(b[2]-a[2])*.035/length,insetZ=(b[0]-a[0])*.035/length;
    clothGrid(hangingFabric,28,5,(u,v)=>{
      const crease=Math.sin(u*(17.+1.7*i)+.6*Math.sin(u*19.));
      const depth=.031+.023*v+.008*crease*Math.sin(Math.PI*v);
      const point=[T.MathUtils.lerp(a[0],b[0],u)+insetX*depth/.035,
        eaveY-.047-v*(.071+.021*Math.sin(u*Math.PI))+.004*crease,
        T.MathUtils.lerp(a[2],b[2],u)+insetZ*depth/.035];
      return [point,.38+.082*crease+.11*(1-v),u,.22+v*.12];
    });
    rod([a[0]+insetX,eaveY-.079,a[2]+insetZ],[b[0]+insetX,eaveY-.079,b[2]+insetZ],.012,charcoal);
    rod([a[0],a[1]-.033,a[2]],[crown[i][0],crown[i][1]-.036,crown[i][2]],.011,charcoal);
    const inner=(u,y)=>[T.MathUtils.lerp(a[0],b[0],u)+insetX*2.6,y,T.MathUtils.lerp(a[2],b[2],u)+insetZ*2.6];
    for(let bay=0;bay<2;bay++) {
      const knee=inner((bay+.5)/2,eaveY-(i===2?.125:.17));
      rod(inner(bay/2,eaveY-.068),knee,.009,charcoal);
      rod(knee,inner((bay+1)/2,eaveY-.068),.009,charcoal);
    }
  }
  roofPatch(capRidge[0],capRidge[1],capRidge[2],capRidge[3],4);
  const canopy=new T.Mesh(clothGeometry(roofFabric),canopyCloth);
  canopy.castShadow=canopy.receiveShadow=true;
  scene.add(canopy);
  const curtainCreases=[
    [.70,.53,.74,.98,.020,.036], [.58,.56,.52,.96,.027,.035], [.45,.60,.36,.91,.023,.027],
    [.73,.54,.88,.79,.016,.027], [.41,.54,.23,.88,.021,.022], [.84,.54,.99,.94,.017,.024],
    [.66,.47,.71,.12,.028,.043], [.55,.49,.48,.06,.021,.045], [.78,.44,.88,.09,.019,.036],
    [.46,.47,.30,.15,.025,.036], [.72,.39,.61,.29,.020,.038], [.60,.31,.76,.19,.021,.048],
    [.49,.19,.69,.07,.017,.046], [.84,.22,.73,.11,.015,.039], [.34,.32,.49,.21,.019,.036],
    [.27,.16,.44,.06,.019,.033], [.42,.81,.54,.94,.018,.019],
  ].map(([x,y,ex,ey,width,depth])=>({x,y,dx:ex-x,dy:ey-y,width,depth,length:Math.hypot(ex-x,ey-y)}));
  function foldIndent(u,h,phase) {
    let displacement=0,shade=0;
    for(const fold of curtainCreases) {
      const along=((u-fold.x)*fold.dx+(h-fold.y)*fold.dy)/(fold.length*fold.length);
      if(along<=0||along>=1) continue;
      const taper=Math.sin(Math.PI*along)**.65;
      const signed=((u-fold.x)*fold.dy-(h-fold.y)*fold.dx)/fold.length;
      const bend=.010*taper*Math.sin(phase+along*4);
      const t=(signed-bend)/(fold.width*(1.02+.60*taper));
      const lip=Math.exp(-1.6*t*t);
      const trough=Math.exp(-((t-.97)**2)*1.1);
      displacement+=fold.depth*.56*(lip-.65*trough)*taper;
      shade+=(.05*lip-.21*trough)*taper;
    }
    return [displacement,shade];
  }
  const footRubber=material('#19181a',{roughness:.93});
  for(const [panel,[px,,pz]] of bounds.entries()) {
    const side=panel===0||panel===3?1:-1,inside=panel<2?1:-1;
    const point=(a,y,b)=>[px+side*a*gazeboCos+inside*b*gazeboSin,y,pz-side*a*gazeboSin+inside*b*gazeboCos];
    const rear=panel<2;
    const waist=[1.21,1.07,1.02,1.062][panel];
    const tieA=[.25,.17,.14,.050][panel],tieB=[.105,.10,.16,.28][panel];
    const phase=[1.1,2.65,.5,1.8][panel];
    const tint=rear?.62:panel===2?.74:.93;
    const post=point(tieA,0,tieB);
    instance(round,footRubber,post[0],(eaveY-.038)/2,post[2],.022,eaveY-.038,.022);
    instance(smoothRound,footRubber,post[0],.052,post[2],.174,.10,.161,0,0,0,'#908b87');
    const hemCenter=point(tieA-.031,0,tieB+.031);
    shadeContact(hemCenter[0],.003,hemCenter[2],.70,.57,'',gazeboYaw);
    shadeContact(post[0],.003,post[2],.28,.25);
    const innerHem=point(tieA+.095,0,tieB+.055);
    shadeContact(innerHem[0],.004,innerHem[2],.41,.29,'',gazeboYaw);
    const foldedHem=point(tieA-.073,0,tieB+.074);
    shadeContact(foldedHem[0],.004,foldedHem[2],.27,.20,'',gazeboYaw);

    for(const leaf of [0,1]) {
      clothGrid(hangingFabric,rear?19:37,rear?27:46,(s,h)=>{
        const u=(leaf+s)*.5;
        const theta=-1.75+u*(rear?6.31:5.74);
        const hem=.027+.058*(.5+.5*Math.cos(u*6.1+phase))+.052*(1-leaf)*s**3
          +.022*Math.sin(13*u+phase)**2;
        const splitEdge=leaf?(1-s)**3:s**3;
        const y=T.MathUtils.lerp(hem,eaveY-.072,h);
        const upper=Math.max(0,(y-waist)/(eaveY-.072-waist));
        const lower=Math.max(0,(waist-y)/(waist-hem));
        const fan=upper**1.05,skirt=lower**.76;
        const cos=Math.cos(theta),sin=Math.sin(theta);
        const edgeA=-.015+((rear?.70:panel===3?.46:.54)+.045*Math.sin(phase))*Math.max(0,(u-.43)/.57)**.96;
        const edgeB=.015+(.59+.07*Math.cos(phase))*Math.max(0,(.46-u)/.46)**1.02;
        const upperFold=(1-fan)*Math.sin(upper*2.7+u*8+phase);
        const buckle=Math.exp(-((lower-.61-.16*Math.sin(5.9*u+phase))**2)/.023);
        const pouch=Math.sin(Math.PI*lower)**1.2;
        const twist=.10*Math.sin(lower*5.2+u*5.2+phase)*pouch;
        const turn=theta+.24*lower*Math.sin(phase+2.2*u)+.043*buckle+twist;
        const mainFold=u*22.2+1.24*Math.sin(u*7.4+phase)+1.26*upperFold+1.26*lower*Math.sin(phase+6.6*u)+.76*buckle;
        const skirtFace=Math.exp(-((u-.67)**2)/.009)*skirt;
        const crease=(.52+.48*Math.cos(mainFold))**1.8;
        const nearTie=(y-waist)/.25;
        const cross=nearTie-.51*Math.sin(u*8.3+phase);
        const gathering=cross*Math.exp(-cross*cross*5)*Math.cos(mainFold+.7)
          +.37*Math.sin(9*nearTie+3.3*u+phase)*Math.exp(-2.2*nearTie*nearTie);
        const pinch=(upper-.27-.20*Math.sin(6.6*u+phase))/.112;
        const diagonal=pinch*Math.exp(-pinch*pinch)*Math.sin(Math.PI*upper)**.55;
        const [dart,dartShade]=foldIndent(rear?(u+.5)%1:u,h,phase);
        const rearPhase=2*Math.PI*(u*4.6+.12*Math.sin(phase+u*8)+.22*lower*Math.sin(5*u+phase));
        const rearPleat=rear?(.50+.50*Math.cos(rearPhase))**1.65:0;
        const indent=dart+.012*gathering+.013*diagonal;
        const tuck=Math.exp(-((upper-.92)**2)/.021)*Math.cos(29*u+phase)*.017;
        const bias=leaf?.64:.43;
        const line=bias+.20*(1-h)*Math.sin(phase+2.3)+.12*Math.sin(h*4.8+phase);
        const ridge=(s-line)/(.090+.093*skirt);
        const pleat=Math.exp(-ridge*ridge)-.58*Math.exp(-((ridge-1.30)**2));
        const crushed=(lower-.65-.22*(s-.5)-.10*Math.cos(s*5+phase))/.114;
        const lap=crushed*Math.exp(-crushed*crushed)*Math.sin(Math.PI*s);
        const folds=(.39*Math.sin(mainFold)-.20*crease+.052*Math.sin(1.63*mainFold+1.8*h))
          *(.017+.048*skirt+.044*fan)*(1-.68*skirtFace)-indent+tuck
          +(.040*fan+.050*skirt)*pleat+.026*lap+(rear?.052:0)*(rearPleat-.30)*(skirt+.56*fan);
        const edgeTurn=Math.sin(Math.PI*s)**.75;
        const kicked=skirt*(.5+.5*Math.cos(phase+5.1*u));
        const foldFlare=(rear?.190:panel===3?.128:.155);
        const pooled=lower**10;
        const radiusX=.094+skirt*(foldFlare+.037*Math.sin(u*8.7+phase))-.025*pooled+.024*kicked;
        const radiusZ=.074+skirt*(.095+.039*Math.cos(u*10.1+phase))-.015*pooled;
        const split=(leaf?1:-1)*(.018+.008*Math.sin(lower*7+phase))*skirt*splitEdge;
        const a=T.MathUtils.lerp(tieA-Math.cos(turn)*radiusX,edgeA,fan)-cos*folds+split-.040*skirt+.055*kicked*Math.sin(phase);
        const b=T.MathUtils.lerp(tieB-Math.sin(turn)*radiusZ+.031*skirt,edgeB,fan)-sin*folds
          +.035*(1-leaf)*s**4*(1-fan)-.029*leaf*(1-s)**4*skirt;
        const clipSag=.032*Math.sin(10.3*Math.PI*u+phase)**2*upper**7;
        const edgeDroop=.022*(1-h)**6*Math.sin(u*17.6+phase)+.008*(1-h)**5*Math.cos(u*42)-clipSag;
        const hemRoll=.033*Math.exp(-((h-.028)**2)/.0011);
        const stitch=.08*(1-edgeTurn)**6+.12*(1-h)**48;
        const selvedge=.5+.5*Math.cos(s*2*Math.PI);
        const rolledEdge=.060*selvedge**22*Math.sin(4*h+phase);
        const pocket=.27*(1-leaf)*splitEdge*pouch;
        const marling=.031*Math.sin(u*59.4+h*37+phase)*Math.cos(h*31.7-u*26.1)
          +.019*Math.sin(u*37.4-h*56+phase);
        const shade=tint*(1.06+.19*fan-.15*skirt+.79*dartShade+marling
          -(rear?.40:0)*rearPleat*(.24+.76*(skirt+fan))-.12*pleat*(fan+skirt)+.22*lap-.14*crease*(.40+.60*edgeTurn)*(1-.70*skirtFace)
          -stitch-hemRoll-.074*buckle-.68*pocket+rolledEdge-.086*gathering-.072*diagonal
          -1.6*Math.max(0,indent)+.026*Math.sin(7.2*s+phase));
        return [point(a,y+edgeDroop,b),shade,s,h];
      });
    }
    if(rear) clothGrid(hangingFabric,12,16,(s,h)=>{
      const angle=2.8+s*2.7;
      const y=.061+(eaveY-.14)*h;
      const flare=Math.min(1,Math.abs(y-waist)/waist);
      const radius=.041+.025*flare;
      return [point(tieA-radius*Math.cos(angle),y,tieB-radius*Math.sin(angle)),tint*(.48+.12*s),s,h];
    });
    clothGrid(hangingFabric,26,4,(s,v)=>{
      const theta=s*Math.PI*2;
      const rise=.020*Math.cos(theta+.8)*side+.006*Math.sin(2*theta+phase);
      const width=.047+.012*Math.sin(theta+phase);
      const ring=1+.040*Math.sin(2*Math.PI*v);
      return [point(tieA-.109*ring*Math.cos(theta),waist+rise+(v-.5)*width,
        tieB-.088*ring*Math.sin(theta)),tint*(.65+.12*Math.sin(Math.PI*v)-.12*(v**13+(1-v)**13)),s,v*.13];
    });
    clothGrid(hangingFabric,5,4,(s,v)=>{
      const twist=.014*s*v;
      const a=tieA+.041+.032*s-.030*v;
      const b=tieB-.078-.014*Math.sin(Math.PI*v)-twist;
      return [point(a,waist-.009-.061*v+.008*s,b),tint*(.72+.12*s-.07*v),s*.13,v*.19];
    });
    for(const extension of [.20,.45]) for(const alongSide of [false,true]) {
      const a=alongSide?.017:extension,b=alongSide?extension:.022;
      rod(point(a,eaveY-.066,b),point(a,eaveY-.112,b),.007,charcoal);
    }
    const keeper=point(tieA+.047,waist-.010,tieB-.079);
    instance(ellipsoid,footRubber,...keeper,.009,.006,.003,0,gazeboYaw,0);
  }
  const curtainAssembly=new T.Mesh(clothGeometry(hangingFabric),drapes);
  animateInWind(drapes, `
    float fall=1.0-smoothstep(.12,1.00,position.y);
    transformed.x+=.019*windStrength*fall*sin(windTime*2.7+position.z*2.3);
    transformed.z+=.013*windStrength*fall*sin(windTime*2.7+position.x*2.9);`);
  curtainAssembly.castShadow=curtainAssembly.receiveShadow=true;
  scene.add(curtainAssembly);
  function festoon(u) {
    return canopyPoint(u,.941,eaveY-.052-.083*Math.sin(Math.PI*u));
  }
  for(let i=0;i<24;i++) rod(festoon(i/24),festoon((i+1)/24),.0042,charcoal);
  for(let i=0;i<9;i++) {
    const [x,y,z]=festoon(.035+i*.116);
    rod([x,y+.002,z],[x,y-.025,z],.011,charcoal);
    instance(ellipsoid,linen,x,y-.045,z,.024,.026,.023,0,0,0,'#877e6e');
  }

  const sideCord=v=>canopyPoint(.056,.12+.84*v,eaveY-.108-.10*Math.sin(Math.PI*v));
  for(let i=0;i<12;i++) rod(sideCord(i/12),sideCord((i+1)/12),.0032,charcoal);
  for(let i=0;i<5;i++) {
    const [x,y,z]=sideCord(.10+.19*i);
    rod([x,y,z],[x,y-.025,z],.007,charcoal);
    instance(ellipsoid,linen,x,y-.046,z,.023,.024,.023,0,0,0,i%2?'#787668':'#9a906b');
  }

  function shelteredFinish(original) {
    const finish = original.clone();
    finish.onBeforeCompile=shader=>{
      Object.assign(shader.uniforms,{skylightMap:{value:skylightMap},gazeboDaylight,lamplight});
      shader.vertexShader='varying vec3 furnitureWorld;\n'+shader.vertexShader.replace(
        '#include <project_vertex>', `#include <project_vertex>
        vec4 furniturePoint=vec4(transformed,1.0);
        #ifdef USE_INSTANCING
          furniturePoint=instanceMatrix*furniturePoint;
        #endif
        furnitureWorld=(modelMatrix*furniturePoint).xyz;`);
      shader.fragmentShader='varying vec3 furnitureWorld; uniform sampler2D skylightMap; uniform float lamplight;\n'+openCanopyLight+shader.fragmentShader.replace(
        '#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec2 floorUV=clamp((furnitureWorld.xz-vec2(5.2,-1.65))/vec2(5.45,3.85),0.0,1.0);
        vec3 lightField=texture2D(skylightMap,vec2(floorUV.x,(1.0+144.0*floorUV.y)/292.0)).rgb;
        float aboveDeck=smoothstep(.03,.78,furnitureWorld.y);
        float opening=mix(.28*lightField.r,lightField.b,.53+.26*aboveDeck);
        vec3 surfaceFacing=inverseTransformDirection(normal,viewMatrix);
        float facesLawn=smoothstep(-.50,.72,surfaceFacing.z);
        float woodBounce=(1.0-smoothstep(-.55,.59,surfaceFacing.y))*(.21+.53*aboveDeck);
        float fill=.16+.39*opening+.21*facesLawn*aboveDeck+.075*woodBounce;
        vec3 warmBounce=mix(vec3(1),vec3(1.24,1.10,.90),woodBounce*(1.0-opening));
        reflectedLight.indirectDiffuse*=warmBounce*fill*mix(lightField.g,1.0,.62+.38*aboveDeck);
        float skyBounce=canopyDaylight(furnitureWorld.xz)*(.42+.40*facesLawn+.18*woodBounce);
        skyBounce*=mix(lightField.g,1.0,.38+.39*aboveDeck);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.92,.85,.77)*skyBounce;
        reflectedLight.indirectSpecular*=mix(.18,.69,opening)*(.62+.38*aboveDeck);
        reflectedLight.directDiffuse*=mix(.26,.81,smoothstep(-1.48,1.24,furnitureWorld.z));`)
        .replace('#include <opaque_fragment>', `#include <opaque_fragment>
          float warmRim=.24+.50*max(0.,surfaceFacing.y)+.41*(1.-facesLawn);
          gl_FragColor.rgb+=lamplight*vec3(.91,.44,.17)*diffuseColor.rgb*warmRim;`);
    };
    return finish;
  }
  const furnitureFrame=shelteredFinish(charcoal);
  furnitureFrame.color.set('#323833');
  const furnitureLinen=shelteredFinish(linen);
  furnitureLinen.color.set('#71716a');
  furnitureLinen.roughness=.97;
  furnitureLinen.map=curtainMap;
  furnitureLinen.side=T.DoubleSide;
  furnitureLinen.vertexColors=true;
  const sling={position:[],uv:[],color:[],index:[]};
  const slingProfile=[[.225,.435],[.135,.418],[-.045,.401],[-.179,.413],[-.205,.461],
    [-.215,.527],[-.235,.663],[-.268,.816],[-.303,.966],[-.324,1.103],[-.318,1.124]];
  clothGrid(sling,10,(slingProfile.length-1)*3,(u,v)=>{
    const step=v*(slingProfile.length-1),row=Math.min(slingProfile.length-2,Math.floor(step));
    const [z,y]=slingProfile[row].map((value,axis)=>T.MathUtils.lerp(value,slingProfile[row+1][axis],step-row));
    const roundedTop=T.MathUtils.smoothstep(y,1.08,1.124)*.014;
    const across=(u-.5)*(.455+.018*v-roundedTop);
    const fullness=1-(2*u-1)**2;
    const raised=T.MathUtils.smoothstep(v,.24,.52);
    const welt=raised*Math.exp(-((Math.sin((y-.577)*Math.PI/.128)/.35)**2));
    const padding=fullness*(.033-.019*welt);
    const seatCrease=Math.exp(-(((v-.29)/.125)**2));
    const tone=.96-.17*(Math.abs(2*u-1))**12-.30*welt-.21*fullness*seatCrease;
    return [[across,y-fullness*.031*(1-raised)-roundedTop*(2*u-1)**6,
      z+raised*(padding-fullness*.028)],tone,u,v];
  });
  clothGrid(sling,10,7,(u,v)=>{
    const angle=Math.PI*v;
    return [[(u-.5)*.454,1.116+.014*Math.sin(angle)-.011*(2*u-1)**6,
      -.323+.015*Math.cos(angle)],.80+.10*Math.sin(angle),u,v*.07];
  });
  const slingForm=clothGeometry(sling);
  function chair(x,z,angle) {
    const p=(a,b,c)=>[x+a*Math.cos(angle)+c*Math.sin(angle),b,z-a*Math.sin(angle)+c*Math.cos(angle)];
    instance(slingForm,furnitureLinen,...p(0,0,0),1,1,1,0,angle);
    for(const side of [-.24,.24]) {
      rod(p(side,.025,.253),p(side,.62,-.155),.013,furnitureFrame);
      rod(p(side,.025,-.294),p(side,.572,.164),.013,furnitureFrame);
      rod(p(side,.402,-.189),p(side,1.123,-.322),.014,furnitureFrame);
      rod(p(side,.404,-.189),p(side,.438,.23),.012,furnitureFrame);
      rod(p(side,.628,-.211),p(side,.601,.173),.018,furnitureFrame);
      const pivot=p(side*1.04,.316,.025);
      instance(ellipsoid,metal,...pivot,.008,.009,.009);
      for(const depth of [.253,-.294]) {
        const [cx,,cz]=p(side,0,depth);
        instance(round,footRubber,cx,.016,cz,.018,.026,.018);
        shadeContact(cx,.004,cz,.086,.082);
        shadeContact(cx,.005,cz,.036,.035);
      }
    }
    for(const [y,depth] of [[.435,.222],[1.121,-.322],[.21,-.19]]) rod(p(-.24,y,depth),p(.24,y,depth),.013,furnitureFrame);
    const [backX,,backZ]=p(0,0,-.17);
    shadeContact(backX,.003,backZ,.83,.94,'',angle);
  }
  for(const [u,v,width,depth] of [[.28,.31,1.92,1.65],[.72,.29,2.07,1.72]]) {
    const [x,,z]=canopyPoint(u,v,0);
    shadeContact(x,.003,z,width,depth,'',gazeboYaw);
  }
  const chairs=[[8.44,-1.03,-.12],[9.83,-1.14,-.59]];
  for(const [x,z,angle] of chairs) chair(x,z,angle);
  const tableX=9.19,tableZ=-.94,tableAngle=-.09;
  const tablePoint=(a,b,c)=>[tableX+a*Math.cos(tableAngle)+c*Math.sin(tableAngle),b,tableZ-a*Math.sin(tableAngle)+c*Math.cos(tableAngle)];
  for(const a of [-.306,.306]) for(const c of [-.205,.205]) {
    const foot=tablePoint(a*1.11,.018,c*1.12);
    rod(foot,tablePoint(a,.612,c),.014,furnitureFrame);
    shadeContact(foot[0],.004,foot[2],.087,.083);
    shadeContact(foot[0],.005,foot[2],.036,.034);
  }
  for(const c of [-.23,.23]) rod(tablePoint(-.34,.608,c),tablePoint(.34,.608,c),.015,furnitureFrame);
  for(const a of [-.34,.34]) rod(tablePoint(a,.608,-.23),tablePoint(a,.608,.23),.015,furnitureFrame);
  for(let i=0;i<7;i++) box(furnitureFrame,...tablePoint((i-3)*.094,.618,0),.087,.012,.445,tableAngle);
  shadeContact(tableX,.003,tableZ,1.23,.99,'',tableAngle);

  const rackFinish=material('#b5b4ab',{roughness:.65,metalness:.18});
  const rackGroup='shelterRack';
  let rackOpen=false;
  const rackCenter=[8.15,-.7], rackYaw=-.13;
  const rackPoint=(a,y,b)=>[rackCenter[0]+a*Math.cos(rackYaw)+b*Math.sin(rackYaw),y,rackCenter[1]-a*Math.sin(rackYaw)+b*Math.cos(rackYaw)];
  for(const depth of [-.16,.16]) {
    for(const side of [-1,1]) {
      const foot=rackPoint(side*.30,.013,depth);
      rod(foot,rackPoint(-side*.337,.81,depth),.0064,rackFinish,rackGroup);
      shadeContact(foot[0],.005,foot[2],.080,.074,rackGroup);
    }
    rod(rackPoint(-.355,.81,depth),rackPoint(.355,.81,depth),.0072,rackFinish,rackGroup);
    instance(ellipsoid,footRubber,...rackPoint(0,.381,depth),.012,.013,.008,0,0,0,white,rackGroup);
  }
  for(let i=0;i<8;i++) {
    const a=-.355+i*.71/7;
    rod(rackPoint(a,.81,-.16),rackPoint(a,.81,.16),i===0||i===7?.0065:.0026,rackFinish,rackGroup);
  }
  const rackCloth={position:[],uv:[],color:[],index:[]};
  clothGrid(rackCloth,17,13,(u,v)=>{
    const edge=(u-.5)*.49+.029*Math.sin(v*7.4)+.018*Math.cos(v*17.3);
    const rise=Math.sin(Math.PI*v);
    const crease=Math.sin(23*u+v*5.1+.73*Math.sin(14*v));
    const fold=Math.pow(.5+.5*crease,3)*Math.pow(rise,.8);
    const hem=Math.exp(-Math.min(u,1-u,v,1-v)*27);
    const point=rackPoint(edge+.085,.024+.028*fold+.012*hem,(v-.5)*.43+.146+.017*Math.cos(u*11.));
    return [point,.88-.27*fold-.16*hem+.08*rise,u*.74,v*.68];
  });
  const paleCloth=material('#c5c6c1',{map:curtainMap,roughness:.98,side:T.DoubleSide,vertexColors:true});
  instance(clothGeometry(rackCloth),paleCloth,0,0,0,1,1,1,0,0,0,white,rackGroup);
  shadeContact(rackCenter[0]+.085,.020,rackCenter[1]+.146,.52,.45,rackGroup,rackYaw);

  function pot(x,y,z,r,h,finish=ceramic) {
    const geo = new T.CylinderGeometry(r,r*.70,h,28);
    const mesh = new T.Mesh(geo,finish);
    mesh.position.set(x,y+h/2,z);
    mesh.castShadow = mesh.receiveShadow = true;
    scene.add(mesh);
    shadeContact(x,y+.005,z,r*2.15,r*2.15);
    instance(smoothRound,finish,x,y+h-.018,z,r*1.055,.046,r*1.055);
    instance(smoothRound,soil,x,y+h+.007,z,r*.9,.008,r*.9);
  }
  const returnFlowers = [
    {x:3.58,radius:.185,potHeight:.27,spread:.24,rise:.43,stems:10,color:'#dc6857'},
    {x:5.48,radius:.188,potHeight:.31,spread:.27,rise:.54,stems:9,color:'#f290a0'},
    {x:1.75,radius:.145,potHeight:.22,spread:.23,rise:.50,stems:8,color:'#f1ceb1'},
  ];
  for(const {x,radius,potHeight} of returnFlowers) pot(x,planterCopingTop,planterCopingZ,radius,potHeight);
  const shelteredPot=shelteredFinish(ceramic);
  shelteredPot.color.set('#66665d');
  const herbX=9.28, herbZ=-.65;
  pot(herbX,0,herbZ,.13,.236,shelteredPot);
  const patioHerb=randomSequence(48281);
  for(let branch=0;branch<12;branch++) {
    const angle=branch*2.39996, length=.14+patioHerb()*.23;
    const reach=length*(.23+.46*patioHerb());
    const root=[herbX+Math.cos(angle)*.055,.22,herbZ+Math.sin(angle)*.055];
    const middle=[root[0]+Math.cos(angle)*reach*.43,.24+length*.58,root[2]+Math.sin(angle)*reach*.43];
    const end=[root[0]+Math.cos(angle)*reach,.24+length,root[2]+Math.sin(angle)*reach];
    rod(root,middle,.0024,twig);
    rod(middle,end,.0021,twig);
    for(let i=1;i<=5;i++) {
      const t=i/5;
      const x=T.MathUtils.lerp(middle[0],end[0],t), y=T.MathUtils.lerp(middle[1],end[1],t);
      const z=T.MathUtils.lerp(middle[2],end[2],t);
      const tone=.38+.35*patioHerb();
      tint.setRGB(tone*.84,tone,tone*.72);
      instance(leafGeo,leaf,x,y,z,.022+.011*patioHerb(),.014,.016+.013*patioHerb(),
        .36+(patioHerb()-.5)*.8,angle+i*.63,.16,tint,'perennial');
    }
  }

  const potProfile=[
    [.069,0],[.077,.009],[.081,.031],[.113,.216],[.116,.229],
    [.122,.232],[.123,.246],[.120,.251],[.114,.249],[.111,.239],[.100,.158]
  ];
  const nurseryFinish=material('#242522',{roughness:.65,envMapIntensity:.30,side:T.DoubleSide});
  const stairPot=vesselBody(potProfile,.5);
  instance(stairPot,nurseryFinish,stairPotX,stairPotBase,stairPotZ,1,1,1,.028,.13,-.045);
  instance(smoothRound,soil,stairPotX+.007,stairPotBase+.159,stairPotZ+.004,.102,.008,.102,.028,.13,-.045);

  const borderBowl=vesselBody([[.067,0],[.077,0],[.079,.012],[.078,.020],
    [.098,.046],[.124,.095],[.137,.142],[.138,.149],[.144,.151],
    [.145,.161],[.142,.166],[.133,.166],[.129,.158],[.121,.119]],.18);
  const borderClay=material('#a06045',{roughness:.89,side:T.DoubleSide});
  const borderSeed=randomSequence(48790);
  for(const [x,scale,finish,reach,rise,stems] of [
    [6.25,.84,borderClay,.090,.145,7],
    [8.44,.95,nurseryFinish,.100,.105,9],
    [9.56,1.10,borderClay,.073,.214,6]
  ]) {
    const z=planterCopingZ, base=planterCopingTop, top=base+.135*scale;
    instance(borderBowl,finish,x,base,z,scale,scale,scale);
    instance(smoothRound,soil,x,top,z,.127*scale,.007,.127*scale);
    shadeContact(x,base,z,.25*scale,.25*scale);
    for(let i=0;i<stems;i++) {
      const a=i*2.39996+borderSeed()*.4, dx=Math.cos(a), dz=Math.sin(a);
      const spread=reach*(.45+.73*borderSeed()), h=rise*(.42+.73*borderSeed());
      const root=[x+dx*.022,top,z+dz*.022], tip=[x+dx*spread,top+h,z+dz*spread];
      rod(root,tip,.0021,twig);
      for(let j=1;j<=6;j++) {
        const t=j/6, yaw=a+(j%2?1:-1)*.84, size=.020+.014*borderSeed();
        const cx=root[0]+(tip[0]-root[0])*t+Math.cos(yaw)*size*.75;
        const cz=root[2]+(tip[2]-root[2])*t+Math.sin(yaw)*size*.75;
        const tone=.51+.35*borderSeed();
        instance(leafGeo,leaf,cx,top+h*t,cz,size,.012,size*(rise>.2?.45:.74),
          .23,-yaw,.22,tint.setRGB(tone*.77,tone,tone*.62),'marginPerennial');
      }
    }
  }

  const duckX=6.88,duckZ=1.37;
  const duck=duckModel.scene;
  duck.name='Garden duck';
  duck.position.set(duckX,.021,duckZ);
  duck.rotation.y=.18;
  duck.traverse(node=>{
    if(!node.isMesh) return;
    node.castShadow=node.receiveShadow=true;
    if(node.material.name==='Weathered sunflower yellow') {
      node.material.color.setRGB(.74,.64,.20);
      node.material.envMapIntensity=.50;
    }
  });
  scene.add(duck);
  shadeContact(duckX,.021,duckZ,.30,.31);

  const chestX=16.13, chestZ=4.37, chestWidth=1.72, chestDepth=.51, chestAngle=0;
  const chestCos=Math.cos(chestAngle), chestSin=Math.sin(chestAngle);
  const chestPoint=(x,y,z)=>[chestX+x*chestCos+z*chestSin,y,chestZ-x*chestSin+z*chestCos];
  function chestFinish(color,lid) {
    const finish=material(color,{map:woodMap,roughness:.92});
    finish.onBeforeCompile=shader=>{
      shader.uniforms.chestLid={value:lid};
      shader.vertexShader='varying vec3 chestSurface;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n chestSurface=(instanceMatrix*vec4(position,1.0)).xyz;');
      shader.fragmentShader=`uniform bool chestLid; varying vec3 chestSurface;
        float timberNoise(vec2 p) {
          vec2 n=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          vec4 s=fract(sin(dot(n,vec2(17.91,67.73))+vec4(0.,17.91,67.73,85.64))*24312.87);
          return mix(mix(s.x,s.y,f.x),mix(s.z,s.w,f.x),f.y);
        }
      `+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec2 face=chestLid ? chestSurface.xz : vec2(chestSurface.y,chestSurface.x+chestSurface.z*.53);
        float broad=timberNoise(face*vec2(4.0,45.0));
        float grain=timberNoise(face*vec2(34.0,333.0));
        float boards=timberNoise(face*vec2(7.0,22.0));
        float worn=smoothstep(.49,.81,boards*.78+.23*grain);
        float lateWood=(.50+.50*sin(face.y*410.0+9.0*broad+4.0*grain))
          *(1.0-smoothstep(.54,1.83,fwidth(face.y*410.0)));
        float shade=chestLid ? 1.0 : mix(.58,1.0,smoothstep(.35,.68,chestSurface.y+.027*grain));
        diffuseColor.rgb*=shade*(.80+.19*broad+.15*grain-.13*lateWood);
        diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.89,.97,1.06),worn*.77);`);
    };
    return finish;
  }
  const chestFace=chestFinish('#9e876f',false);
  const chestLid=chestFinish('#ffe0cf',true);
  box(wood,chestX,.655,chestZ,chestWidth,.63,chestDepth-.016,chestAngle,'#ac9b85');
  const slatCount=16, slatWidth=chestWidth/slatCount;
  for(const side of [-1,1]) for(let i=0;i<slatCount;i++) {
    const shade=.67+(.5+.5*Math.sin(i*3.1))*.23;
    box(chestFace,...chestPoint(-chestWidth*.5+(i+.5)*slatWidth,.655,side*(chestDepth*.5-.005)),
      slatWidth-.004,.596,.018,chestAngle,tint.setRGB(shade,shade*.95,shade*.88));
  }
  box(charcoal,chestX,.966,chestZ,chestWidth+.029,.017,chestDepth+.013,chestAngle);
  const lidWidth=chestDepth/4+.007;
  for(let i=0;i<4;i++) box(chestLid,...chestPoint(0,.993,(i-1.5)*lidWidth),
    chestWidth+.047,.040,lidWidth-.0007,chestAngle,i%2?'#f8e9da':'#f1dfd0');
  for(const side of [-1,1]) {
    const end=side*(chestWidth*.5+.006);
    const endBoardWidth=chestDepth/5;
    for(let i=0;i<5;i++) {
      box(chestFace,...chestPoint(end-side*.009,.652,(i-2)*endBoardWidth),
        endBoardWidth-.0025,.590,.021,chestAngle+Math.PI*.5,i%2?'#b8ab9d':'#afa096');
    }
    box(charcoal,...chestPoint(end+side*.005,.821,0),.009,.036,.127,chestAngle);
    rod(chestPoint(end+side*.014,.831,-.052),chestPoint(end+side*.014,.831,.052),.0058,charcoal);
  }
  shadeContact(chestX,groundHeight(chestX,chestZ)+.006,chestZ,chestWidth+.11,chestDepth+.17,'',chestAngle);

  let stairScreen;
  for(const x of [.09,18.05]) {
    const verts=[],tex=[];
    const edgeZ=2.95,postPitch=2.20;
    const stairFence=x>1;
    const subdivisions=stairFence?12:4;
    const surface=at=>{
      const slack=Math.abs(Math.sin((at-edgeZ)*Math.PI/postPitch));
      const base=at>site.depth ? woodlandJoin(x,at) :
        stairFence ? slope(at) : Math.min(slope(at),groundHeight(x,at));
      const height=stairFence?1.26-slack*(.10+.028*Math.sin(at*2.7)):1.32-.043*slack;
      const drape=stairFence?slack*(.041+.015*Math.sin(at*7.7)):0;
      return {base,height,drape};
    };
    for(let i=0;i<Math.ceil((12-edgeZ)*subdivisions/postPitch);i++) {
      const z=edgeZ+i*postPitch/subdivisions, next=Math.min(12,z+postPitch/subdivisions);
      const a=surface(z),b=surface(next);
      verts.push(x+a.drape,a.base,z,x,a.base+a.height,z,x,b.base+b.height,next,
        x+a.drape,a.base,z,x,b.base+b.height,next,x+b.drape,b.base,next);
      tex.push(z,0,z,a.height,next,b.height,z,0,next,b.height,next,0);
      if(i%subdivisions===0) box(metal,x,a.base+.66,z,.033,1.37,.035);
    }
    const geo=new T.BufferGeometry();
    geo.setAttribute('position',new T.Float32BufferAttribute(verts,3));
    geo.setAttribute('uv',new T.Float32BufferAttribute(tex,2));
    geo.computeVertexNormals();
    const fence=privacyScreen.clone();
    fence.side=T.DoubleSide;
    if(stairFence) stairScreen=fence;
    else fence.color.set('#526d61');
    fence.customProgramCacheKey=()=>stairFence?'garden-stair-screen':'garden-boundary-screen';
    fence.onBeforeCompile=shader=>{
      privacyScreen.onBeforeCompile(shader);
      shader.fragmentShader=shader.fragmentShader.replace('#include <roughnessmap_fragment>',`#include <roughnessmap_fragment>
        float age=sin(screenPoint.x*7.7+sin(screenPoint.y*5.2))*cos(screenPoint.y*11.3+screenPoint.x*2.7);
        float fold=.5+.5*cos(screenPoint.x*28.3+2.7*sin(screenPoint.x*8.6)+screenPoint.y*2.9);
        float wet=1.0-smoothstep(.02,.25,screenPoint.y);
        ${stairFence?`
          vec2 meshPoint=screenPoint*vec2(208.0,247.0);
          vec2 width=fwidth(meshPoint);
          vec2 resolved=1.0-smoothstep(vec2(.38),vec2(.93),width);
          vec2 center=abs(fract(meshPoint+.10*sin(meshPoint.yx*3.14159))-.5);
          vec2 strand=1.0-smoothstep(vec2(.21),vec2(.21)+max(vec2(.045),width*.43),center);
          float coverage=1.0-(1.0-strand.x)*(1.0-strand.y);
          float fiber=dot(resolved,vec2(.06,.085)*sin(meshPoint*3.14159));
          vec2 flecks=screenPoint*vec2(213.0,337.0);
          float faded=(1.0-smoothstep(.60,2.4,max(fwidth(flecks.x),fwidth(flecks.y))))
            *sin(flecks.x+.87*sin(flecks.y))*cos(flecks.y+.67*sin(flecks.x));
          diffuseColor.rgb*=mix(vec3(1.0),vec3(.62,.71,.65),wet)
            *(.97+.15*age+.09*fold+fiber+.10*faded);
          vec2 nap=screenPoint*vec2(151.0,219.0);
          vec2 napFilter=1.0-smoothstep(vec2(.7),vec2(2.6),fwidth(nap));
          float slub=sin(nap.x+1.6*sin(nap.y*.27))*cos(nap.y+.8*sin(nap.x*.43));
          diffuseColor.rgb*=1.0+.26*slub*napFilter.x*napFilter.y;
          float woven=mix(.94,.58+.42*coverage,min(resolved.x,resolved.y));
          float slack=abs(sin((screenPoint.x-2.95)*3.14159265/2.20));
          float edge=1.26-slack*(.10+.028*sin(screenPoint.x*2.7))-screenPoint.y;
          float binding=1.0-smoothstep(.011,.026+fwidth(edge),edge);
          float seam=1.0-smoothstep(.006,.018+fwidth(screenPoint.x),abs(mod(screenPoint.x-2.95+1.10,2.20)-1.10));
          diffuseColor.rgb*=1.0-.17*binding-.10*seam;
          woven=mix(woven,1.0,max(binding,seam));
          diffuseColor.a*=mix(.20,1.0,woven);
        `:`
          vec2 meshPoint=screenPoint*vec2(402.0,473.0);
          vec2 meshFilter=1.0-smoothstep(vec2(.55),vec2(3.1),fwidth(meshPoint));
          float meshFiber=dot(meshFilter,vec2(cos(meshPoint.x),sin(meshPoint.y)))*.5;
          diffuseColor.rgb*=mix(vec3(1.0),vec3(.58,.68,.62),wet)*(.92+.12*age+.14*meshFiber+.13*fold);
        `}`);
    };
    fence.transparent=true;
    fence.opacity=stairFence?1:.23;
    fence.depthWrite=false;
    // The boundary is a single plane. Like the stair screen it has no back layer to sort.
    fence.forceSinglePass=true;
    scene.add(new T.Mesh(geo,fence));
  }
  const fenceGrowth=randomSequence(4878);
  const fenceBriar=material('#776b53',{roughness:.96});
  for(let i=0;i<16;i++) {
    const z=4.03+i*.38+fenceGrowth()*.25;
    const level=slope(z);
    const reach=.45+fenceGrowth()*.99;
    const drift=(fenceGrowth()-.37)*.67;
    let node=[18.016,level-.016,z];
    for(let j=1;j<=6;j++) {
      const t=j/6;
      const tip=[18.01-.054*t*fenceGrowth(),level+reach*t,z+drift*t+Math.sin(j*.83+i)*.095*t];
      rod(node,tip,.0048-.0027*t,fenceBriar,'distantWood');
      if(j>2 && fenceGrowth()>.43) {
        const side=j%2===0?1:-1;
        const fork=[tip[0]-.028,tip[1]+.05+fenceGrowth()*.15,tip[2]+side*(.08+fenceGrowth()*.16)];
        rod(tip,fork,.0022,fenceBriar,'distantWood');
      }
      node=tip;
    }
  }

  const masonry = material('#c3c4b8', { map:stoneWallMap, normalMap:stoneWallNormal,
    normalScale:new T.Vector2(.31,.31), side:T.DoubleSide });
  const wallBase=material('#a1a48f',{map:stoneWallMap,normalMap:stoneWallNormal,side:T.DoubleSide,normalScale:new T.Vector2(.53,.53)});
  function retainingWall(x0,x1) {
    const bedding={positions:[],uv:[]}, coping={positions:[],uv:[]};
    const chip=randomSequence(Math.round(x0*1907+7));
    const edge=wallEdge;
    const crest=wallCrest;
    function face(target,a,b,c,d,u,v,du,dv) {
      target.positions.push(...a,...b,...c,...a,...c,...d);
      target.uv.push(u,v,u+du,v,u+du,v+dv,u,v,u+du,v+dv,u,v+dv);
    }
    for(let start=x0;start<x1;) {
      const end=Math.min(x1,start+.25+chip()*.26), width=end-start;
      const x=start+.003, x2=end-.003, z=edge(x), z2=edge(x2);
      const h=crest(start), h2=crest(end), top=h+.048*(chip()-.5), top2=h2+.041*(chip()-.5);
      const depth=.073+chip()*.057, u=chip()*.69;
      face(bedding,[start,h-.49,z+.023],[end,h2-.49,z2+.023],[end,h2-.105,z2+.018],[start,h-.105,z+.018],start*.62,.05,width*.62,.26);
      face(coping,[x,top-.145,z],[x2,top2-.145,z2],[x2,top2,z2+.026],[x,top,z+.026],u,.10,width*.58,.56);
      face(coping,[x,top,z+.026],[x2,top2,z2+.026],[x2,top2-.019,z2+depth],[x,top-.019,z+depth],u,.63,width*.58,.29);
      face(coping,[x2,top2-.145,z2],[x2,top2-.145,z2+depth],[x2,top2-.019,z2+depth],[x2,top2,z2+.026],u,.17,.13,.43);
      start=end;
    }
    for(const [surface,finish] of [[bedding,wallBase],[coping,masonry]]) {
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(surface.positions,3));
      geometry.setAttribute('uv',new T.Float32BufferAttribute(surface.uv,2));
      geometry.computeVertexNormals();
      const wall=new T.Mesh(geometry,finish);
      wall.castShadow=wall.receiveShadow=true;
      scene.add(wall);
    }
  }
  function exposedCourse(x0,x1) {
    const points=[], colors=[], uv=[], soilContact=[], backing=[];
    const chip=randomSequence(487831);
    const blocks=['#868681','#797976','#a7a69e','#a19d94','#7f807b','#948d81','#92948e','#7c7c75'];
    const color=new T.Color();
    const stone=material('#ffffff',{map:stoneMap,bumpMap:stoneMap,bumpScale:.0015,
      vertexColors:true,roughness:.96,side:T.DoubleSide});
    const jointMaterial=material('#77746b',{roughness:1,side:T.DoubleSide});
    stone.onBeforeCompile=shader=>{
      shader.uniforms.courseDuff={value:leafMouldMap};
      shader.vertexShader='attribute float soilContact; varying float bedding; varying vec3 blockPoint;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n blockPoint=position; bedding=soilContact;');
      shader.fragmentShader=`varying vec3 blockPoint; varying float bedding; uniform sampler2D courseDuff;
        float mineral(vec2 p) {
          vec2 cell=floor(p), f=fract(p); f=f*f*(3.0-2.0*f);
          vec4 n=fract(sin(dot(cell,vec2(27.13,61.93))+vec4(0.,27.13,61.93,89.06))*43758.5453);
          return mix(mix(n.x,n.y,f.x),mix(n.z,n.w,f.x),f.y);
        }
      `+shader.fragmentShader.replace('#include <map_fragment>',`#include <map_fragment>
        vec2 st=vec2(blockPoint.x+.29*blockPoint.y,blockPoint.y+.38*blockPoint.z);
        float patchiness=mineral(st*13.1), grit=mineral(st*66.0);
        float band=mineral(st*vec2(9.0,41.0)+vec2(0.,patchiness*.9));
        float chips=smoothstep(.57,.84,band*.68+grit*.32);
        diffuseColor.rgb*=.72+.35*patchiness+.24*grit;
        diffuseColor.rgb+=vec3(.17,.17,.16)*chips;
        float coarse=mineral(st*vec2(36.,44.))*.61+grit*.39;
        diffuseColor.rgb*=.78+.38*smoothstep(.22,.74,coarse);
        diffuseColor.rgb+=vec3(.082,.083,.073)*smoothstep(.66,.83,coarse);
        float fissure=abs(band-.46+.3*(patchiness-.5)+.22*(grit-.5));
        float cut=(1.0-smoothstep(.017,.068+fwidth(band)*.55,fissure))*smoothstep(.38,.70,patchiness);
        diffuseColor.rgb*=1.0-.17*cut;
        float weather=smoothstep(.68,.84,patchiness*.67+grit*.33);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.18,.16,.098),weather*.35);
        float moss=smoothstep(.52,.78,patchiness*.61+band*.39)*smoothstep(.26,.65,bedding+.32*grit);
        diffuseColor.rgb=mix(diffuseColor.rgb,vec3(.153,.167,.085),moss*.40);
        if(bedding>.001) {
          vec2 bank=blockPoint.xz;
          float dirt=mineral(bank*5.2)+.32*mineral(bank*19.0);
          float cover=smoothstep(.24,.68,bedding+.68*(dirt-.59));
          vec3 soil=texture2D(courseDuff,bank*.59+vec2(.026,.013)).rgb;
          float endFace=smoothstep(16.13,16.79,bank.x)*smoothstep(.24,.80,bedding);
          vec3 packed=texture2D(courseDuff,bank*2.71+vec2(.17,.61)).rgb;
          vec3 earth=mix(packed,vec3(.118,.107,.076),.49)*(.86+.27*dirt);
          soil=mix(soil,earth,endFace);
          diffuseColor.rgb=mix(diffuseColor.rgb,soil*(.72+.35*dirt),cover);
          diffuseColor.rgb=mix(diffuseColor.rgb,mix(vec3(.123,.130,.105),earth,.48),endFace*.70);
        }
      `);
    };
    jointMaterial.onBeforeCompile=shader=>{
      shader.uniforms.courseJointMap={value:stoneMap};
      shader.vertexShader='varying vec3 jointPoint;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>','#include <begin_vertex>\n jointPoint=position;');
      shader.fragmentShader='varying vec3 jointPoint; uniform sampler2D courseJointMap;\n'+shader.fragmentShader.replace(
        '#include <color_fragment>',`#include <color_fragment>
          vec2 uvJoint=vec2(jointPoint.x,jointPoint.y+.38*jointPoint.z);
          float grains=texture2D(courseJointMap,uvJoint*2.7).g;
          diffuseColor.rgb*=.76+.74*grains;
        `);
    };
    function facet(a,b,c,shade,contact=[0,0,0]) {
      soilContact.push(...contact);
      for(const [x,y,z] of [a,b,c]) {
        points.push(x,y,z);
        colors.push(color.r*shade,color.g*shade,color.b*shade);
        uv.push(x*2.7+z*.5,y*3.1+z*.86);
      }
    }
    const courseSeam=x=>-.195+.030*Math.sin(x*5.31)+.021*Math.sin(x*9.41+.7);
    const shear=x=>.047*Math.sin(x*17.71)+.018*Math.cos(x*9.13);
    function block(start,end,row) {
      const depth=.054+.047*chip(), zBias=-.001-.019*chip();
      const base=row===1?courseSeam:()=>-.55;
      const top=row===0?courseSeam:()=>0;
      const corner=(u,v,recess)=>{
        const at=start+(end-start)*u;
        const height=base(at)+(top(at)-base(at))*v;
        const x=at+((1-u)*shear(start)+u*shear(end))*(.5+height/.46);
        return [x,stoneCap(x)+height,stoneFront(x)+zBias+recess];
      };
      color.set(blocks[Math.floor(chip()*blocks.length)]);
      const outline=[[.04+.11*chip(),.016],[.83+.10*chip(),.012],[.988,.07+.14*chip()],
        [.99,.74+.18*chip()],[.85+.10*chip(),.984],[.025+.10*chip(),.987],
        [.012,.72+.18*chip()],[.009,.12+.18*chip()]];
      const rim=outline.map(([u,v])=>corner(u,v,.004+.006*chip()));
      const front=outline.map(([u,v])=>corner(.5+(u-.5)*(.95+.036*chip()),.5+(v-.5)*(.90+.073*chip()),-.005-.015*chip()));
      const leftSpall=corner(.21+.17*chip(),.32+.25*chip(),-.014-.013*chip());
      const rightSpall=corner(.60+.19*chip(),.43+.22*chip(),-.012-.012*chip());
      const rear=rim.map(([x,y,z])=>{
        const back=z+depth;
        return [x,Math.min(y-.028,groundHeight(x,back)-.032),back];
      });
      for(let k=0;k<rim.length;k++) {
        const next=(k+1)%rim.length, a=rim[k],b=rim[next],c=front[next],d=front[k];
        const center=k>0&&k<4?rightSpall:leftSpall;
        facet(c,d,center,.965+.065*chip());
        if(k===0)facet(c,leftSpall,rightSpall,.98);
        if(k===4)facet(d,rightSpall,leftSpall,1.02);
        facet(b,a,d,.88+.09*chip());facet(b,d,c,.9+.07*chip());
        const farA=rear[k],farB=rear[next];
        const bankShade=1-.43*T.MathUtils.smoothstep((a[0]+b[0])*.5,15.61,17.02);
        const lipDirt=.35+.26*Math.sin((a[0]+b[0])*2.46);
        facet(a,b,farB,.79*bankShade,[lipDirt,lipDirt,.98]);
        facet(a,farB,farA,.77*bankShade,[lipDirt,.98,.98]);
        if(k>0&&k<rim.length-1)facet(rear[0],farA,farB,.49*bankShade,[1,1,1]);
      }
    }
    for(let start=x0;start<x1;) {
      const run=Math.min(x1,start+1.24+chip()*.69);
      for(let row=0;row<2;row++) {
        for(let x=start;x<run;) {
          let end=Math.min(run,x+(row===1&&x===start?.24:.32)+chip()*.33);
          if(run-end<.17)end=run;
          block(x,end,row);
          x=end;
        }
      }
      const end=Math.min(x1,run+.25+chip()*.18);
      if(end>run+.04)block(run,end,2);
      for(let x=start;x<end;x+=.19) {
        const next=Math.min(end,x+.19);
        const a=[x,stoneCap(x)-.53,stoneFront(x)+.022],b=[next,stoneCap(next)-.53,stoneFront(next)+.022];
        const c=[next,Math.min(stoneCap(next)-.058,yardHeight(next,b[2])-.022),b[2]];
        const d=[x,Math.min(stoneCap(x)-.058,yardHeight(x,a[2])-.022),a[2]];
        backing.push(...a,...c,...b,...a,...d,...c);
      }
      start=end;
    }
    for(const [vertices,finish] of [[points,stone],[backing,jointMaterial]]) {
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
      if(vertices===points) {
        geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
        geometry.setAttribute('color',new T.Float32BufferAttribute(colors,3));
        geometry.setAttribute('soilContact',new T.Float32BufferAttribute(soilContact,1));
      }
      geometry.computeVertexNormals();
      const mesh=new T.Mesh(geometry,finish);
      mesh.castShadow=mesh.receiveShadow=true;
      scene.add(mesh);
    }
  }
  await yieldBuild();
  retainingWall(.13,7.40);
  exposedCourse(11.21,site.stair.left-.075);
  retainingWall(site.stair.right+.075,site.width-.1);

  const green = new T.Color();
  function foliage(x,y,z,sx,sy,sz,tone,group,geometry=ellipsoid) {
    green.setRGB(tone*.84,tone,tone*.72);
    if(group==='ivy') {
      const atlas = (Math.floor(x*77+z*131)%ivyLeaves.length+ivyLeaves.length)%ivyLeaves.length;
      const light=.46+tone*.40;
      green.setRGB(light,light,light);
      instance(ivyLeaves[atlas],ivyLeaf,x,y,z,sx,sy*1.6,sz*1.34,(random()-.5)*1.8,random()*6.28,(random()-.5)*1.5,green,group);
      return;
    }
    instance(geometry,leaf,x,y,z,sx,sy,sz,(random()-.5)*1.5,random()*6.28,(random()-.5)*1.5,green,group);
  }

  function onStair(x,z,margin=0) {
    return x>site.stair.left-margin && x<site.stair.right+margin && z>site.stair.start-.05 && z<site.stair.start+site.stair.tread*site.stair.count+.10;
  }
  for(let i=0;i<10200;i++) {
    if ((i & 255) === 0) await yieldBuild();
    const x=random()*site.width, z=2.99+random()*4.44;
    if(onStair(x,z,.018)||inLawnBed(x,z,.025)) continue;
    const toe=bankToe(x);
    if(z<toe-.12) {
      if(random()>.42) continue;
      const tall=.007+random()*.013, shade=.83+.24*random();
      instance(lawnTuft,lawnShoot,x,vergeSurface(x,z)-.002,z,.010,tall,.014,0,random()*6.28,0,
        tint.setRGB(shade*.98,shade,shade*.84),'grass');
    } else {
      const direction=random()*6.28, length=.09+random()*.20;
      const drift=.53+.20*Math.sin(x*1.8-z)+.19*Math.sin(x*5.1+z*2.4);
      if(random()>drift*.75) continue;
      const radius=.016+random()*.019, tone=.45+random()*.34;
      for(let j=0;j<4;j++) {
        const f=j/4, fx=x+Math.sin(direction)*f*length+Math.cos(direction)*.022*(j%2?1:-1);
        const fz=z+Math.cos(direction)*f*length+terraceBankOffset(fx)*(1-T.MathUtils.smoothstep(z,6.54,7.43));
        if(!onStair(fx,fz)) foliage(fx,groundHeight(fx,fz)+.012+.023*Math.sin(f*Math.PI),fz,
          radius*.58,.006,radius*.48,tone,'ivy',leafGeo);
      }
    }
  }

  const meadow=randomSequence(566591);
  for(let i=0;i<6400;i++) {
    if ((i & 255) === 0) await yieldBuild();
    const x=.10+meadow()*(site.width-.20), z=2.95+meadow()*2.39;
    const toe=bankToe(x)+terraceBankOffset(x);
    if(z<2.96 || z>toe+.09 || inLawnBed(x,z,.043) || onStair(x,z,.025)) continue;
    if(z<3.36 && (x<stepLeft || (x>stepRight && x<10.56))) continue;
    const footfall=Math.hypot((x-7.4272)*1.04,(z-3.3821)*3.32);
    const dryPatch=Math.hypot((x-9.63)*.57,(z-4.36-.24*(x-9.63))*1.49);
    const dry=(1-T.MathUtils.smoothstep(Math.min(footfall,dryPatch),.34,1.10))*(.68+.32*meadow());
    const sward=.53*Math.sin(x*4.41+z*3.13)+.29*Math.sin(z*12.3-x*2.8)+.18*Math.cos(x*13.4+z*16.1);
    const patch=T.MathUtils.smoothstep(sward,-.52,.57);
    const byIvy=T.MathUtils.smoothstep(z,toe-.48,toe);
    const nearDeck=(1-T.MathUtils.smoothstep(Math.abs(x-7.379),2.6,5.7));
    const track=3.89+.14*Math.sin(x*1.21)+.085*Math.cos(x*3.1);
    const traffic=1-T.MathUtils.smoothstep(Math.abs(z-track),.10,.40);
    const rate=.20+.22*nearDeck+.14*byIvy+.34*patch-.21*dry-.13*traffic;
    if(meadow()>rate) continue;
    const count=1+Math.floor((1+2.9*patch)*(1-.66*traffic)*meadow());
    const bearing=.43*Math.sin(x*2.7+z*4.2)+.32*Math.cos(z*8.6-x*1.4);
    for(let shoot=0;shoot<count;shoot++) {
      const px=x+(meadow()-.5)*.064,pz=z+(meadow()-.5)*.045;
      if(pz<2.99 || pz>toe || inLawnBed(px,pz,.043) || onStair(px,pz,.025)) continue;
      const size=.68+.83*meadow();
      const tall=(.013+.016*patch+.012*meadow()+.007*byIvy)*size*(1-.55*traffic)*(1-.29*dry);
      const straw=Math.min(1,dry*.74+traffic*.44), olive=.72+.47*meadow();
      tint.setRGB(olive*(.39+.32*straw),olive*(.55-.081*straw),olive*(.25+.09*straw));
      instance(lawnTuft,lawnShoot,px,vergeSurface(px,pz)-.001,pz,.009*size,tall,.012*size,
        0,bearing+(meadow()-.5)*2.8,0,tint,'grass');
    }
  }

  const vergeSeed=randomSequence(410702), turfEdge={positions:[],colors:[],indices:[]};
  const rootTones=['#514333','#665541','#796646','#6c5a43','#524834'].map(pigment=>new T.Color(pigment));
  const dryTones=['#8b7648','#9c8852','#b0a071','#736144','#948253'].map(pigment=>new T.Color(pigment));
  const liveTones=['#636c35','#6c753d','#798945','#93964f','#8b8b4e'].map(pigment=>new T.Color(pigment));
  function sodProfile(x) {
    const worn=Math.exp(-((x-7.37)**2)/.068);
    const u=(x-stepLeft)/stepWidth;
    // The thin left shoulder gives way to exposed, broken root mats across the landing.
    const pocket=(center,width)=>Math.max(0,1-Math.abs(u-center)/width);
    const erosion=Math.max(pocket(.24,.054),pocket(.49,.024),pocket(.68,.077),pocket(.89,.034));
    const shoulder=T.MathUtils.smoothstep(u,.13,.34);
    const rough=.48*Math.sin(x*11.4)+.27*Math.cos(x*29.1)+.16*Math.sin(x*68.2)+.09*Math.cos(x*139.8);
    const mass=(.27+.54*shoulder+.18*rough)*(1-.83*erosion);
    const crownZ=2.967+.034*erosion-.014*mass+.012*rough;
    const crownY=.392+.043*mass+.004*rough;
    const back=crownZ+.093+.038*mass;
    return {worn,mass,crownZ,crownY,back};
  }
  function sodSurface(x,z) {
    const {mass,crownZ,crownY,back}=sodProfile(x);
    if(z<crownZ) return T.MathUtils.lerp(.388,crownY,T.MathUtils.smoothstep(z,crownZ-.022-.025*mass,crownZ));
    return Math.max(vergeSurface(x,Math.max(2.961,z)),
      T.MathUtils.lerp(crownY,vergeSurface(x,back)-.004,T.MathUtils.smoothstep(z,crownZ,back)));
  }
  for(let station=0;station<=128;station++) {
    const x=stepLeft+stepWidth*station/128;
    const {mass,crownZ,crownY,back}=sodProfile(x);
    const tooth=.003*Math.sin(x*147)+.0015*Math.cos(x*236);
    const inset=.009+.024*mass;
    const rows=[[crownZ-.019-.011*mass,.3908],[crownZ+inset+tooth,.3915],
      [crownZ+inset*.72,crownY-.010*mass-.002],[crownZ+tooth,crownY-.009*mass],
      [crownZ+.002,crownY],[crownZ+.029,sodSurface(x,crownZ+.029)],[back,vergeSurface(x,back)-.004]];
    const color=rootTones[Math.floor(vergeSeed()*rootTones.length)];
    const lights=[.29,.15,.23,.57,.84,1.02,.96];
    for(let row=0;row<rows.length;row++) {
      const [z,y]=rows[row],light=lights[row];
      turfEdge.positions.push(x,y,z);
      turfEdge.colors.push(color.r*light,color.g*light,color.b*light);
      if(station && row) {
        const i=station*rows.length+row,previous=i-rows.length;
        turfEdge.indices.push(previous-1,previous,i-1,previous,i,i-1);
      }
    }
  }
  function vergeBlade(x,y,z,dx,dz,bend,tipHeight,width,color) {
    const len=Math.hypot(dx,dz)||1,wx=dz*width/len,wz=-dx*width/len;
    const midX=x+.49*dx,midZ=z+.49*dz,i=turfEdge.positions.length/3;
    turfEdge.positions.push(x-wx,y,z-wz,x+wx,y,z+wz,midX+.66*wx,y+bend,midZ+.66*wz,
      midX-.66*wx,y+bend,midZ-.66*wz,x+dx,y+tipHeight,z+dz);
    for(const light of [.58,.67,.95,.89,1.10]) turfEdge.colors.push(color.r*light,color.g*light,color.b*light);
    turfEdge.indices.push(i,i+1,i+2,i,i+2,i+3,i+3,i+2,i+4);
  }
  for(let cluster=0;cluster<515;cluster++) {
    if ((cluster & 63) === 0) await yieldBuild();
    const x=stepLeft+.009+vergeSeed()*(stepWidth-.018);
    const {mass,worn,crownZ,crownY}=sodProfile(x);
    const z=crownZ+.20*vergeSeed()**1.6;
    const direction=vergeSeed()*Math.PI*2;
    const dry=vergeSeed()<.17+.59*worn+.14*mass;
    const palette=dry?dryTones:liveTones,color=palette[Math.floor(vergeSeed()*palette.length)];
    const long=.035+.071*vergeSeed(),height=(dry?.022:.039)*(.50+1.12*vergeSeed());
    for(let leaf=0;leaf<5;leaf++){
      const originX=x+.010*(vergeSeed()-.5),originZ=z+.008*(vergeSeed()-.5);
      const y=sodSurface(originX,originZ)-.002;
      const bearing=direction+leaf*(.61+.28*vergeSeed()),length=long*(.61+.62*vergeSeed());
      vergeBlade(originX,y,originZ,Math.cos(bearing)*length,Math.sin(bearing)*length,
        height,.006+.27*height,.0011+.0016*vergeSeed(),color);
    }
    if(z<crownZ+.019 && vergeSeed()<.45+.35*mass) {
      const dx=.026*(vergeSeed()-.5),dz=-.025-.019*vergeSeed();
      vergeBlade(x,crownY-.002,crownZ,dx,dz,.001,.392-crownY,.0009+.0007*vergeSeed(),color);
    }
  }
  for(let bunch=0;bunch<99;bunch++) {
    const x=stepLeft+.015+vergeSeed()*(stepWidth-.030);
    const {mass,crownZ,crownY}=sodProfile(x);
    if(vergeSeed()>.38+.57*mass) continue;
    const sweep=(vergeSeed()-.5)*.064;
    for(let n=0;n<6;n++) {
      const px=x+(vergeSeed()-.5)*.026, z=crownZ+.002*vergeSeed();
      const dx=sweep+(vergeSeed()-.5)*.027,dz=-.008-.021*vergeSeed();
      const fall=(.3915-crownY)*(.44+.51*vergeSeed());
      const color=dryTones[Math.floor(vergeSeed()*dryTones.length)];
      vergeBlade(px,crownY,z,dx,dz,fall*(.11+.42*vergeSeed()),fall+.005*vergeSeed(),
        .0007+.0014*vergeSeed(),color);
    }
  }
  for(let k=0;k<52;k++) {
    const x=stepLeft+.02+vergeSeed()*(stepWidth-.04),{crownZ}=sodProfile(x);
    const z=Math.min(2.965,crownZ-.02)-.094*vergeSeed()**2;
    const y=.3905,r=.0015+.0055*vergeSeed()**2,i=turfEdge.positions.length/3;
    const c=dryTones[k%dryTones.length];
    turfEdge.positions.push(x-r,y,z-.3*r,x+.4*r,y+.36*r,z-.7*r,x+1.6*r,y,z+.45*r,x-.25*r,y,z+.73*r);
    for(const shade of [.49,.75,.66,.68]) turfEdge.colors.push(c.r*shade,c.g*shade,c.b*shade);
    turfEdge.indices.push(i,i+2,i+1,i,i+3,i+2);
  }
  const turfLip=material('#ffffff',{side:T.DoubleSide,vertexColors:true,roughness:.98});
  turfLip.onBeforeCompile=shader=>{
    receiveCanopyLight(shader);
    shader.uniforms.rootFibers={value:groundFibers};
    shader.vertexShader='varying vec3 rootPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n rootPoint=position;');
    shader.fragmentShader='uniform sampler2D rootFibers; varying vec3 rootPoint;\n'+shader.fragmentShader.replace(
      '#include <color_fragment>',`#include <color_fragment>
        vec2 faceUV=vec2(rootPoint.x,rootPoint.z+rootPoint.y*.62);
        vec3 thatch=texture2D(rootFibers,faceUV*4.6).rgb;
        float fiber=smoothstep(.15,.55,thatch.r);
        diffuseColor.rgb*=.71+.78*fiber;
        diffuseColor.rgb+=vec3(.11,.072,.026)*smoothstep(.41,.70,thatch.g);`);
  };
  canopyReceivers.add(turfLip);
  plantMesh(turfEdge,turfLip);

  function floweringShrub(x,y,z,width,height,count,accent) {
    shadeContact(x,y-.009,z,width*1.50,width*1.32);
    for(let i=0;i<count;i++){
      const a=i*2.39996+random()*.58;
      const spread=width*(.28+random()*.72);
      const h=height*(.45+random()*.55);
      const tx=x+Math.sin(a)*spread, tz=z+Math.cos(a)*spread;
      const junction=[x+(tx-x)*.47,y+h*.63,z+(tz-z)*.47];
      rod([x,y,z],junction,.0039+.0022*random(),twig);
      rod(junction,[tx,y+h,tz],.0023,twig,'herbs');
      for(let j=0;j<18;j++){
        const f=.17+random()*.79, sway=(random()-.5)*.27*height;
        const sz=(.031+random()*.037)*Math.sqrt(height+.18);
        const arch=f+.59*f*(1-f);
        foliage(x+(tx-x)*f+Math.cos(j*2.4)*sway, y+h*arch+(random()-.5)*.15*height, z+(tz-z)*f+Math.sin(j*2.4)*sway,sz,.011,sz*.57,.49+random()*.41,'perennial',leafGeo);
      }
      for(let j=0;j<3;j++){
        const radius=(.026+random()*.031)*Math.sqrt(height+.28);
        const bloom=[tx+(random()-.5)*.16,y+h+random()*.10,tz+(random()-.5)*.16];
        rod([tx,y+h-.07,tz],bloom,.0028,twig,'herbs');
        blossom(...bloom,radius,accent);
      }
    }
  }

  function blossom(x,y,z,r,accent,overhang=false) {
    const yaw=random()*6.28, tilt=(.31+random()*.87)*(overhang?-1.3:1), s=.89+random()*.22;
    tint.set(accent).multiplyScalar(.85+random()*.15);
    const petalPattern=(Math.floor((x+z*.55+y*.76)*381)%corollaFaces.length+corollaFaces.length)%corollaFaces.length;
    instance(corollaFaces[petalPattern],corolla,x,y,z,r*s,r*.83,r,tilt,yaw,(random()-.5)*.9,tint,'roses');
  }

  function meadowFlower(x,y,z,h,lavender=false) {
    const a=random()*6.28, bend=.02+random()*.07;
    const tx=x+Math.cos(a)*bend,tz=z+Math.sin(a)*bend;
    rod([x,y,z],[tx,y+h,tz],.0018,twig,'herbs');
    for(let i=0;i<3;i++) {
      const f=.25+i*.19;
      foliage(x+(tx-x)*f+.021*Math.sin(a+i),y+h*f,z+(tz-z)*f+.022*Math.cos(a+i),
        .034,.007,.012,.55+random()*.38,'herbs',foliageGeo);
    }
    if(lavender) {
      for(let i=0;i<5;i++){
        const d=.016-i*.0015;
        instance(foliageGeo,petal,tx+.024*i/5*Math.cos(a),y+h+i*.013,tz+.024*i/5*Math.sin(a),
          d,.012,d,0,a,0,i%2 ? '#a688b8' : '#6861a0','herbFlowers');
      }
    } else {
      const r=.015+random()*.014;
      for(let i=0;i<9;i++){
        const q=i*6.283/9+a;
        instance(foliageGeo,petal,tx+Math.cos(q)*r,y+h+.006,tz+Math.sin(q)*r,r*.61,.004,r*.29,.16,-q,.12,'#fff0d9','herbFlowers');
      }
      instance(foliageGeo,petal,tx,y+h+.009,tz,r*.43,.011,r*.43,0,0,0,'#e0ad3c','herbFlowers');
    }
  }

  const lavenderStem=material('#778668',{roughness:.96});
  const lavenderFoliage=material('#829181',{roughness:.94,side:T.DoubleSide});
  const lavenderBloom=material('#8f74b3',{roughness:.91});
  const lavenderBud=new T.SphereGeometry(1,5,2);
  await yieldBuild();
  const lavenderLeaf=new T.BufferGeometry();
  lavenderLeaf.setAttribute('position',new T.Float32BufferAttribute([
    0,0,0, -.26,.04,.32, 0,.22,.40, .26,.05,.32,
    -.13,.12,.70, 0,.20,.71, .14,.13,.70, 0,.082,1,
  ],3));
  lavenderLeaf.setIndex([0,1,2,0,2,3,1,4,5,1,5,2,2,5,6,2,6,3,4,7,5,5,7,6]);
  lavenderLeaf.computeVertexNormals();
  function lavenderMound(x,y,z,spread,height,seed,shootCount=88) {
    const shoot=randomSequence(seed), turn=2*Math.PI;
    shadeContact(x,y,z,spread*1.78,spread*1.88);
    for(let i=0;i<shootCount;i++) {
      const angle=i*2.39996+shoot()*.9;
      const radius=spread*(.17+.83*Math.sqrt(shoot())), rise=height*(.26+.73*shoot());
      const dx=Math.cos(angle)*radius*.85, dz=Math.sin(angle)*radius;
      const point=f=>[x+dx*(.18+.82*f*f),y+.002+rise*f,z+dz*(.18+.82*f*f)];
      const flower=i%3!==0 && rise>height*.48;
      const leavesEnd=flower?.62:.87;
      const tip=point(1);
      const bend=point(.61);
      rod(point(0),bend,.0012,lavenderStem,'lavender');
      rod(bend,point(leavesEnd+.08),.0010,lavenderStem,'lavender');
      for(let j=0;j<5;j++) {
        const f=.17+j*(leavesEnd-.17)/4, a=angle+j*1.37;
        const dust=.59+.37*shoot(), length=(.033+.030*shoot())*(1-.32*f);
        tint.setRGB(dust,dust,dust*.92);
        for(const yaw of [a,a+Math.PI]) {
          const [px,py,pz]=point(f);
          instance(lavenderLeaf,lavenderFoliage,px,py,pz,length*.60,length*.52,length,
            -.34-.48*shoot()+.25*f,yaw,(shoot()-.5)*.51,tint,'lavender');
        }
      }
      if(!flower) continue;
      rod(point(leavesEnd+.08),tip,.0009,lavenderStem,'lavenderFlowers');
      const spike=.029+.045*shoot();
      const tone=.65+.35*shoot();
      for(let tier=0;tier<5;tier++) {
        const radius=.0074-tier*.00063, r=.0049-tier*.00046;
        for(let lobe=0;lobe<3;lobe++) {
          const a=angle+lobe*turn/3+tier*.83, lift=tier*spike/5;
          const pigment=tone*(.82+.18*shoot());
          tint.setRGB(pigment*.96,pigment*.86,pigment);
          instance(lavenderBud,lavenderBloom,tip[0]+Math.cos(a)*radius+dx*.38*lift,tip[1]+lift,tip[2]+Math.sin(a)*radius+dz*.38*lift,
            r,.0061,r,.1,a,.1,tint,'lavenderFlowers');
        }
      }
    }
  }

  const mintStem=material('#63764c',{roughness:.91});
  const mintLeaf=material('#739752',{map:pinnateMap,roughness:.73,vertexColors:true,
    side:T.DoubleSide,envMapIntensity:.30});
  const mintBlade=new T.BufferGeometry();
  const mintPositions=[], mintUV=[], mintColors=[], mintIndices=[];
  const mintRows=9;
  for(let row=0;row<mintRows;row++) {
    const t=row/(mintRows-1);
    const width=.31*Math.pow(Math.sin(Math.PI*t),.78)*(1.12-.30*t);
    const serration=row%2===0?1:.86;
    const rib=.17*Math.sin(Math.PI*t)-.19*t*t;
    for(const side of [-1,0,1]) {
      const tone=side===0?.85+.15*t:.67+.28*t;
      mintPositions.push(side*width*serration,rib-Math.abs(side)*width*.36,t);
      mintUV.push(.50+.49*side,t);
      mintColors.push(tone*.95,tone,tone*.94);
    }
    if(!row) continue;
    const current=row*3, last=current-3;
    if(row<mintRows-1) mintIndices.push(last+1,current,current+1,last+1,current+1,current+2);
    if(row>1) mintIndices.push(last,current,last+1,last+1,current+2,last+2);
  }
  mintBlade.setAttribute('position',new T.Float32BufferAttribute(mintPositions,3));
  mintBlade.setAttribute('uv',new T.Float32BufferAttribute(mintUV,2));
  mintBlade.setAttribute('color',new T.Float32BufferAttribute(mintColors,3));
  mintBlade.setIndex(mintIndices);
  mintBlade.computeVertexNormals();

  function peppermintMound(x,y,z,spread,height,seed,shootCount=27) {
    const sprig=randomSequence(seed);
    shadeContact(x,y,z,spread*1.96,spread*1.84,'peppermint');
    for(let i=0;i<shootCount;i++) {
      const bearing=i*2.39996+sprig()*.91;
      const reach=spread*(.19+.81*Math.sqrt(sprig()));
      const rise=height*(.49+.51*sprig());
      const dx=Math.cos(bearing)*reach, dz=Math.sin(bearing)*reach;
      const shoot=f=>[x+dx*(.18+.82*f*f),y+.005+rise*f,z+dz*(.18+.82*f*f)];
      rod(shoot(0),shoot(.61),.0019,mintStem,'peppermint');
      rod(shoot(.61),shoot(1),.0013,mintStem,'peppermint');
      for(let j=0;j<5;j++) {
        const f=.22+j*.18;
        const a=bearing+j*Math.PI*.5+(sprig()-.5)*.62;
        const [px,py,pz]=shoot(f);
        const length=(.056+.040*sprig())*(1-.44*f);
        const tone=.71+.27*sprig()+.08*f;
        tint.setRGB(tone*.81,tone,tone*.79);
        for(const yaw of [a,a+Math.PI]){
          instance(mintBlade,mintLeaf,px,py,pz,length,length,length,
            -.15+.6*(f-.5)+.46*(sprig()-.5),yaw,(sprig()-.5)*.41,tint,'peppermint');
        }
      }
    }
  }

  const herbSoil=.469;
  for(const [x,z,width,height,seed,shootCount] of [
    [6.36,-1.13,.205,.39,679],[6.25,-.36,.222,.33,341],
    [6.39,.47,.216,.44,915],[6.26,1.31,.234,.38,681],[6.34,2.25,.236,.43,418],
  ]) lavenderMound(x,herbSoil,z,width,height,seed,shootCount);
  for(const [x,z,width,height,seed,shootCount] of [
    [6.36,-.75,.211,.21,386],[6.36,.04,.228,.26,983],
    [6.27,.88,.239,.28,705],[6.37,1.77,.233,.25,426],[6.36,2.50,.172,.17,210],
  ]) peppermintMound(x,herbSoil,z,width,height,seed,shootCount);

  for(const {x,potHeight,spread,rise,stems,color} of returnFlowers) {
    floweringShrub(x,planterCopingTop+potHeight,planterCopingZ,spread,rise,stems,color);
  }
  const roses = [
    [13.36,planterSoil,4.16,.17,.19,5,'#b64763'],
  ];
  roses.forEach(entry=>floweringShrub(...entry));
  const roseGrowth = randomSequence(79271);
  const roseLeaf = material('#dddacf', {map:pinnateMap, alphaMap:roseMask, alphaTest:.40, vertexColors:true, side:T.DoubleSide, roughness:.67, envMapIntensity:.24});
  roseLeaf.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      float skyward=.5+.5*dot(normal,normalize(mat3(viewMatrix)*vec3(0.,1.,0.)));
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.92,1.01,.90)*(.15+.32*skyward);
      reflectedLight.directDiffuse*=.71;`);
  };
  const squashLeaf=material('#d4dbcb',{map:palmateMap,vertexColors:true,
    side:T.DoubleSide,roughness:.95,envMapIntensity:.12});
  squashLeaf.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>',`#include <lights_fragment_end>
      float transmitted=gl_FrontFacing ? .045 : .095;
      #if NUM_DIR_LIGHTS > 0
        float backlight=smoothstep(-.12,.84,-dot(normal,directionalLights[0].direction));
        transmitted+=backlight*(gl_FrontFacing ? .10 : .28);
      #endif
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.82,1.,.61)*transmitted;`);
  };
  squashLeaf.customProgramCacheKey=()=> 'garden-squash-lamina';
  const greenCane = material('#657043', {roughness:.89});
  const fineStem = new T.CylinderGeometry(.76, 1, 1, 5, 1, true);
  const plantEuler = transform.rotation.clone().reorder('YXZ');
  const fullTurn = Math.PI*2;
  function plantInstance(form, finish, point, size, pitch, yaw, roll, color, group) {
    transform.position.fromArray(point);
    transform.scale.fromArray(size);
    transform.quaternion.setFromEuler(plantEuler.set(pitch,yaw,roll));
    transform.updateMatrix();
    store(form,finish,color,group);
  }
  function plantStem(a,b,r,group) {
    transform.position.set((a[0]+b[0])*.5,(a[1]+b[1])*.5,(a[2]+b[2])*.5);
    axis.set(b[0]-a[0],b[1]-a[1],b[2]-a[2]);
    transform.scale.set(r,axis.length(),r);
    transform.quaternion.setFromUnitVectors(up,axis.normalize());
    transform.updateMatrix();
    store(fineStem,greenCane,white,group);
  }
  const openPetals=material('#fff3ef',{vertexColors:true,side:T.DoubleSide,roughness:.77,envMapIntensity:.25});
  openPetals.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
      reflectedLight.indirectDiffuse+=diffuseColor.rgb*.075;`);
  };
  function frond(point,yaw,size,pitch,light) {
    tint.setRGB(light*.88,light*(.99+roseGrowth()*.035),light*.82);
    plantInstance(roseSpray,roseLeaf,point,[size*.70,size*.95,size*.84],pitch+.11,yaw,(roseGrowth()-.5)*1.28,tint,'roseFoliage');
  }
  const roseClumps=[
    [10.19,2.39,.26,.30,.11],[10.00,2.46,.31,.32,.10],
    [9.83,2.40,.23,.28,.085],[9.62,2.46,.22,.28,.06],
    [9.43,2.40,.32,.28,.093],[9.12,2.46,.18,.23,.04],
    [8.77,2.42,.23,.28,.055],[8.35,2.43,.25,.29,.065],
  ];
  for(const [x,z,rise,reach,drop] of roseClumps) {
    for(let i=0;i<6;i++) {
      const heading=i*2.39996+roseGrowth()*.78, dx=Math.sin(heading)*(.23+.15*roseGrowth());
      const trailing=i<(x>9.79?3:x>9.3?2:1);
      const dz=trailing?-reach*(.82+.19*roseGrowth()):(.01+roseGrowth()*.13);
      const high=rise*(.50+.51*roseGrowth()), hang=trailing?drop*(.64+.57*roseGrowth()):-high*(.39+.38*roseGrowth());
      const twist=(roseGrowth()-.5)*.10;
      const cane=t=>[x+dx*t+twist*Math.sin(Math.PI*t),.465+high*Math.sin(Math.PI*t*.80)-hang*t*t-high*.48*t*t,z+dz*t];
      let previous=cane(0);
      for(let j=1;j<=4;j++) {
        const t=j/4, node=cane(t);
        rod(previous,node,.0032-.0015*t,twig,'herbs');
        previous=node;
        const yaw=heading+(j%2?1:-1)*(.78+roseGrowth()*1.20), span=.072+roseGrowth()*.093;
        const lift=.022+roseGrowth()*.067;
        const tip=[node[0]+Math.sin(yaw)*span,node[1]+lift,Math.max(2.07,Math.min(2.64,node[2]+Math.cos(yaw)*span))];
        rod(node,tip,.00165-.0008*t,twig,'herbs');
        frond(node,yaw+1.4,.079+roseGrowth()*.038,(roseGrowth()-.62)*1.5,.57+roseGrowth()*.39);
        for(let l=0;l<2;l++) {
          const f=.26+l*.49, side=l%2?-1:1;
          const p=node.map((v,k)=>v+(tip[k]-v)*f);
          frond(p,yaw+side*(.56+roseGrowth()*.93),.071+roseGrowth()*.048,(roseGrowth()-.51)*1.4,.67+roseGrowth()*.51);
        }
      }
    }
  }
  for(const [x,z,reach] of [[10.19,2.50,.165],[10.02,2.48,.10],[8.49,2.51,.115]]) {
    for(let i=0;i<5;i++) {
      const a=i*.68-1.28, end=[x+Math.sin(a)*reach,.53+roseGrowth()*.075,z+Math.cos(a)*reach*.78];
      plantStem([x,.46,z],end,.0023,'roseCalyces');
      for(let j=0;j<4;j++) frond(end,a+j*1.52,.072+roseGrowth()*.028,.40+roseGrowth()*.59,.56+roseGrowth()*.32);
    }
  }
  const basalGrowth=randomSequence(4621);
  for(const [x,z,width] of [[10.17,2.30,.16],[9.90,2.30,.20],[9.67,2.32,.19],[9.43,2.31,.16],
    [9.20,2.32,.13],[8.93,2.33,.16],[8.58,2.32,.18],[8.29,2.32,.11]]) {
    for(let i=0;i<5;i++) {
      const a=i*2.39996+basalGrowth(), dx=Math.sin(a)*width, dz=Math.cos(a)*.080;
      const tip=[x+dx,.51+basalGrowth()*.051,z+dz];
      plantStem([x,.46,z],tip,.0017,'roseCalyces');
      for(let j=0;j<4;j++) {
        const f=.24+j*.22;
        const p=[x+dx*f,.465+(tip[1]-.465)*f,z+dz*f];
        frond(p,a+(j%2?1:-1)*.92,.074+basalGrowth()*.038,-.12+basalGrowth()*.47,.52+basalGrowth()*.32);
      }
    }
  }
  const floweringCanes=[
    {root:10.07,shoulder:[10.13,.73,2.46],rim:[10.07,.62,2.27],tip:[10.01,.31,2.12],pink:true},
    {root:10.13,shoulder:[10.08,.70,2.49],rim:[9.96,.63,2.32],tip:[9.87,.45,2.18],pink:true},
    {root:9.91,shoulder:[9.95,.72,2.54],rim:[9.99,.80,2.48],tip:[10.13,.76,2.41]},
    {root:9.67,shoulder:[9.84,.77,2.41],rim:[9.82,.65,2.24],tip:[9.77,.45,2.15]},
    {root:9.47,shoulder:[9.50,.64,2.40],rim:[9.42,.70,2.36],tip:[9.42,.78,2.42]},
    {root:8.77,shoulder:[8.92,.70,2.48],rim:[8.84,.64,2.28],tip:[8.74,.44,2.11]},
    {root:8.34,shoulder:[8.42,.65,2.46],rim:[8.31,.57,2.19],tip:[8.20,.37,2.11],pink:true},
    {root:10.04,shoulder:[10.10,.81,2.64],rim:[9.96,.68,2.95],tip:[9.75,.39,3.10],pink:true},
    {root:9.79,shoulder:[9.84,.85,2.68],rim:[9.98,.74,2.85],tip:[10.10,.66,2.99]},
    {root:9.48,shoulder:[9.40,.77,2.63],rim:[9.48,.64,2.96],tip:[9.29,.40,3.08]},
    {root:8.92,shoulder:[9.02,.71,2.60],rim:[8.92,.74,2.79],tip:[8.71,.56,2.97]},
    {root:8.52,shoulder:[8.53,.67,2.61],rim:[8.69,.67,2.90],tip:[8.55,.44,3.04],pink:true},
  ];
  const flowerSprays=[];
  for(const [index,{root,shoulder,rim,tip,pink}] of floweringCanes.entries()) {
    const joints=[[root,.46,2.44],shoulder,rim,tip];
    function canePoint(t) {
      const segment=Math.min(2,Math.floor(t*3)), u=t*3-segment, u2=u*u, u3=u2*u;
      const a=joints[segment],b=joints[segment+1];
      const prev=joints[Math.max(0,segment-1)],next=joints[Math.min(3,segment+2)];
      return a.map((v,k)=>(2*u3-3*u2+1)*v+(3*u2-2*u3)*b[k]
        +(u3-2*u2+u)*(b[k]-prev[k])*.5+(u3-u2)*(next[k]-v)*.5);
    }
    let last=joints[0];
    for(let i=1;i<=9;i++) {
      const t=i/9, node=canePoint(t);
      plantStem(last,node,.0043-.0024*t,'roseCalyces');
      const heading=Math.atan2(node[0]-last[0],node[2]-last[2]);
      const side=i%2?1:-1, yaw=heading+side*(.80+.45*roseGrowth());
      const length=(.112+.060*roseGrowth())*(1-.21*t);
      const leafPitch=.18+.62*t+(roseGrowth()-.5)*.8;
      frond(node,yaw,length,leafPitch,.61+.39*roseGrowth());
      frond(node,heading-side*1.14,length*.78,leafPitch-.37,.71+.34*roseGrowth());
      const bearing=heading-side*(.55+roseGrowth()*.67), span=.045+roseGrowth()*.066;
      const fork=[node[0]+Math.sin(bearing)*span,node[1]+.049+.039*roseGrowth(),node[2]+Math.cos(bearing)*span];
      plantStem(node,fork,.0022-.0008*t,'roseCalyces');
      frond(fork,bearing+.62,length*.66,leafPitch-.41,.76+.35*roseGrowth());
      if((index===0 || index===3 || index===7 || index===9) && (i===6 || i===8)) {
        const outward=rim[2]>2.65?1:-1;
        const split=[node[0]+side*.073,node[1]+.057,node[2]+outward*.045];
        const branchTip=[split[0]+side*.041,split[1]-.021,split[2]+outward*.044];
        plantStem(node,split,.0023,'roseCalyces');
        plantStem(split,branchTip,.0016,'roseCalyces');
        frond(split,bearing+.91,length,.46,.74);
        frond(branchTip,bearing-1.08,length*.82,.69,.88);
        flowerSprays.push({hub:branchTip,node:split,bearing:yaw,count:5,pink});
      }
      if(i===9 || (i>=2 && (i+index)%2===0)) {
        const count=3+Math.floor(roseGrowth()*4);
        flowerSprays.push({hub:fork,node,bearing,count,pink});
      }
      last=node;
    }
  }
  const budPatterns=[];
  for(const [variant,count] of [48,37,54,45].entries()) for(let i=0;i<count;i++) budPatterns.push(variant);
  for(let i=budPatterns.length-1;i>0;i--) {
    const j=Math.floor(roseGrowth()*(i+1));
    [budPatterns[i],budPatterns[j]]=[budPatterns[j],budPatterns[i]];
  }
  await yieldBuild();
  for(const [i,{hub,node,bearing,count,pink}] of flowerSprays.entries()) {
    const [x,y,z]=hub, heading=bearing+roseGrowth()*.72;
    const heads=count-2;
    for(let j=0;j<heads;j++) {
      const cluster=j===0 && (i%4!==1 || count>4);
      const a=heading+j*2.40+.52*(roseGrowth()-.5);
      const reach=j===0?.009:.026+.014*roseGrowth()+.006*j;
      const p=[x+Math.sin(heading)*.023+Math.sin(a)*reach,y+.017+roseGrowth()*.026-.009*j,
        z+Math.cos(heading)*.023+Math.cos(a)*reach];
      plantStem(hub,p,.0016,'roseCalyces');
      const radius=cluster?.048+.012*roseGrowth():.012+.009*roseGrowth();
      const facing=a+(roseGrowth()-.5)*1.34, tilt=.26+roseGrowth()*(j===0?1.12:1.56);
      const variant=(pink?0:2)+(cluster?1:0);
      tint.set(pink?(i%3===0?'#fff1ee':'#ffcbdc'):j%3===1?'#ffe5dd':'#fff9ef').multiplyScalar(.88+roseGrowth()*.17);
      plantInstance(gardenBlooms[variant],openPetals,p,[radius,radius,radius],tilt,facing,(roseGrowth()-.5)*.78,tint,'terraceBlooms');
    }
    for(let j=i;j<budPatterns.length;j+=flowerSprays.length) {
      const a=heading+random()*fullTurn, size=.0055+random()*.0075;
      const r=.035+.027*random();
      const p=[x+r*Math.sin(a),y-.052+random()*.068,z+r*Math.cos(a)];
      plantStem(node,p,.00115,'roseCalyces');
      const tilt=.49+random()*1.26;
      plantInstance(corollaFaces[budPatterns[j]],corolla,p,[size*.70,size*1.12,size],tilt,a,0,pink?'#d67c96':'#dec7ae','roses');
    }
  }
  const clusteredRoses=randomSequence(324832);
  const creamTrusses=[
    [[9.50,.64,2.40],[9.48,.65,2.30],[9.46,.61,2.23],5],
    [[9.46,.67,2.37],[9.42,.69,2.32],[9.40,.70,2.26],6],
    [[9.42,.70,2.36],[9.38,.74,2.34],[9.37,.74,2.28],5],
    [[9.42,.78,2.42],[9.40,.82,2.39],[9.38,.81,2.36],3],
  ];
  for(const [base,elbow,center,count] of creamTrusses) {
    plantStem(base,elbow,.0027,'roseCalyces');
    plantStem(elbow,center,.0020,'roseCalyces');
    frond(elbow,-1.34,.094,.36,.78);
    for(let i=0;i<count;i++) {
      const yaw=i*2.40+.48*clusteredRoses(), reach=.023+.040*Math.sqrt(i/count);
      const p=[center[0]+Math.sin(yaw)*reach,center[1]+.018-.049*i/count+.014*clusteredRoses(),
        center[2]+Math.cos(yaw)*reach*.75];
      const size=.048+.014*clusteredRoses();
      plantStem(center,p,.0015,'roseCalyces');
      tint.set(i%4===0?'#ffe9e5':'#fffaf5').multiplyScalar(.96+.09*clusteredRoses());
      plantInstance(gardenBlooms[3],openPetals,p,[size,size,size],.62+.54*clusteredRoses(),
        yaw,(clusteredRoses()-.5)*.53,tint,'terraceBlooms');
    }
  }
  const caneWood=material('#97866a',{roughness:.91});
  const vineGrowth=randomSequence(324861);
  const vineParts=[];
  function vineStem(from,to,radius,age) {
    vineParts.push({age, add:()=>plantStem(from,to,radius,'terraceVines')});
  }
  function vineLeaf(from,heading,reach,scale,tilt,variant,age) {
    const lift=reach*(.32+.54*vineGrowth());
    const tip=[from[0]+Math.sin(heading)*reach,from[1]+lift,from[2]+Math.cos(heading)*reach];
    vineStem(from,tip,.0027,age);
    const exposure=(age>.67?.95:.64)+.30*vineGrowth();
    const warmth=(age>.67?1.06:.84)+.14*vineGrowth(), width=.72+.40*vineGrowth();
    const roll=(vineGrowth()-.5)*1.47;
    vineParts.push({age,add:()=>{
      tint.setRGB(exposure*warmth,exposure,exposure*(1.72-.78*warmth));
      plantInstance(squashBlades[variant],squashLeaf,tip,[scale*width,scale,scale],tilt,heading,roll,tint,'terraceVines');
    }});
  }
  function squashVine(x,z,height,lean,phase,leader,shoots) {
    const root=[x,.47,z], shoulder=[x+lean*.57,.47+height*.56,z+.018], top=[x+lean*.72,.47+height*.72,z+.035];
    rod(root,shoulder,.0049,caneWood);
    rod(shoulder,top,.0036,caneWood);
    const joints=[];
    let previous=root;
    for(let i=0;i<19;i++) {
      const t=(i+1)/19, a=phase+t*9.4;
      const u=Math.max(0,(t-.58)/.42), bend=Math.sin(Math.PI*u);
      const end=[x+lean*t+.029*Math.cos(a)+leader[0]*u+.065*bend*Math.sin(phase*3),
        .47+height*t+leader[1]*u-.061*bend*bend,
        z+.049*t+.033*Math.sin(a)+leader[2]*u+.051*bend];
      joints.push(end);
      rod(previous,end,.0038-.0018*t,twig,'herbs');
      for(let j=0;j<2;j++) {
        const b=a+j*2.77, small=.012+random()*.010, light=.23+random()*.11;
        foliage(end[0]+Math.sin(b)*.012,end[1]+.009,end[2]+Math.cos(b)*.012,
          small,.004,small*.46,light,'perennial',leafGeo);
      }
      if(i%2===0 || i===5 || i===9 || i===13) {
        const angle=i*2.40+phase+.64*vineGrowth();
        const young=t>.78;
        const scale=(.072+.064*vineGrowth())*(1-.58*t*t);
        vineLeaf(end,angle,(.081+.119*vineGrowth())*(1-.55*t),scale,(young?-1.03:-.68)+vineGrowth()*1.12,(i>>1)%2,t*.83+phase*.015);
      }
      previous=end;
    }
    for(const [at,side] of [[5,1],[9,-1],[18,1]]) {
      const root=joints[at], terminal=at===18;
      const direction=terminal?phase+2.35:phase+side*1.13;
      let previous=root;
      for(let j=1;j<=12;j++) {
        const t=j/12, radius=terminal?.026+.008*t:.016+.007*t;
        const angle=t*5.3;
        const reach=(terminal?.13:.063)*t+radius*Math.sin(angle);
        const point=[root[0]+Math.sin(direction)*reach,
          root[1]+(terminal?.028:.081)*t+radius*(1-Math.cos(angle)),root[2]+Math.cos(direction)*reach];
        vineStem(previous,point,(terminal?.0018:.00105)-.00079*t,.89+at*.012+t*.15);
        previous=point;
      }
    }
    for(const [at,dx,dz,drop] of shoots) {
      const base=joints[at], heading=Math.atan2(dx,dz);
      let joint=base;
      for(let j=1;j<=6;j++) {
        const t=j/6, arch=Math.sin(Math.PI*t);
        const point=[base[0]+dx*t+.042*arch,base[1]+(.088+.055*Math.sin(at))*arch-drop*t*(.38+.69*t),base[2]+dz*t-.021*arch];
        const age=at/19*.54+t*.46+phase*.015;
        vineStem(joint,point,.0028-.0012*t,age);
        const side=j%2===0?-1:1, bearing=heading+side*(.66+.73*vineGrowth());
        const size=(.055+.065*vineGrowth())*(1-.64*t*t);
        vineLeaf(point,bearing,.057+.073*vineGrowth(),size,-.60+vineGrowth()*1.14+t*.24,j%2,age);
        joint=point;
      }
    }
  }
  squashVine(9.68,2.53,.89,.12,.3,[.15,.122,.52],[[4,.47,-.15,.22],[7,-.63,.19,.16],[10,.42,-.19,.12],[12,-.29,-.16,.11],[13,.32,.12,.13]]);
  squashVine(9.16,2.55,1.03,-.11,1.9,[.11,.05,.62],[[3,-.48,-.17,.18],[6,.55,-.24,.19],[9,-.47,.15,.13],[12,.31,.16,.17],[14,-.27,-.11,.12]]);
  vineParts.sort((a,b)=>a.age-b.age).forEach(part=>part.add());

  let scannedSprigs;
  shrub.scene.traverse(node => { if (node.isMesh) scannedSprigs = node; });
  const ranges = [[-1.855,-1.67],[-1.60,-1.28],[-1.14,-.88],[-.50,-.22],[-.13,.14],[.47,.74]];
  const scanGeo = scannedSprigs.geometry;
  const scanPos = scanGeo.attributes.position;
  const scanNormal = scanGeo.attributes.normal;
  const scanUv = scanGeo.attributes.uv;
  const scanIndex = scanGeo.index;
  const forms = ranges.map(([min,max]) => {
    const vertexMap = new Map();
    const normals=[], positions=[], uv=[], indices=[];
    for(let i=0;i<scanIndex.count;i+=3) {
      const a=scanIndex.getX(i), b=scanIndex.getX(i+1), c=scanIndex.getX(i+2);
      const center=(scanPos.getX(a)+scanPos.getX(b)+scanPos.getX(c))/3;
      if(center<min || center>=max) continue;
      for (const id of [a,b,c]) {
        if (!vertexMap.has(id)) {
          vertexMap.set(id,vertexMap.size);
          positions.push(scanPos.getX(id)-(min+max)/2,scanPos.getY(id),scanPos.getZ(id));
          normals.push(scanNormal.getX(id),scanNormal.getY(id),scanNormal.getZ(id));
          uv.push(scanUv.getX(id),scanUv.getY(id));
        }
        indices.push(vertexMap.get(id));
      }
    }
    const geometry=new T.BufferGeometry();
    geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
    geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    geometry.setIndex(indices);
    return geometry;
  });
  const plantFinish = scannedSprigs.material;
  plantFinish.envMapIntensity = .5;
  const [middlePot,nearPot]=returnFlowers;
  for(const [x,y,z,scale,n] of [[middlePot.x,planterCopingTop+middlePot.potHeight,planterCopingZ,.85,3],
    [8.89,.46,2.41,.43,4],[9.61,.46,2.41,.40,3],
    [nearPot.x,planterCopingTop+nearPot.potHeight+.01,planterCopingZ,1.02,4],
    [6.08,.47,.42,.80,3],[6.10,.47,1.58,.79,4],[11.82,planterSoil,4.08,.78,6],
    [12.95,planterSoil,4.38,.58,2],[13.51,planterSoil,4.09,.63,3]]) {
    for(let i=0;i<n;i++) {
      const sprig = new T.Mesh(forms[(i+Math.floor(random()*forms.length))%forms.length],plantFinish);
      const angle=i*2.39996+random()*.46, r=(.034+random()*.135)*scale;
      sprig.position.set(x+r*Math.sin(angle),y-.009,z+r*Math.cos(angle));
      sprig.rotation.set((random()-.5)*.49,angle,(random()-.5)*.52);
      sprig.scale.setScalar(scale*(.62+random()*.60));
      sprig.receiveShadow=true;
      detailedPlants.add(sprig);
    }
  }

  for(let i=0;i<112;i++){
    const n=i%4;
    if(n===0 && i%5===0) meadowFlower(6.08+(random()-.5)*.32,.47,-1.23+random()*2.98,.09+random()*.14,true);
    if(n===1 && i%5===1) meadowFlower(stepRight+.16+random()*(bedWidth-.32),.47,2.42+(random()-.5)*.29,.085+random()*.115,i%3===0);
    if(n===2 && i%5<2) meadowFlower(11.35+random()*2.22,planterSoil,3.88+random()*.54,.09+random()*.29,i%3!==0);
  }
  const containerPlant=botanical.clone();
  const containerRandom=randomSequence(28394);
  for(let boxIndex=0;boxIndex<3;boxIndex++) {
    const center=11.45+boxIndex*1.04;
    const spread=[.21,.17,.22][boxIndex];
    const color=['#9aaa82','#849b74','#acb58c'][boxIndex];
    for(let cluster=0;cluster<4;cluster++) {
      const rootX=center+(cluster-1.5)*.165;
      const rootZ=troughZ-.01+(containerRandom()-.5)*.07;
      for(let i=0;i<18;i++) {
        const a=i*2.39996+containerRandom()*.5;
        const r=.027+containerRandom()*spread*.52;
        const height=.058+containerRandom()*(.078+boxIndex*.020);
        const leafWidth=(.042+containerRandom()*.039)*(boxIndex===1?.79:1);
        const x=rootX+Math.cos(a)*r,z=rootZ+Math.sin(a)*r*.77;
        if(i%4===0) rod([rootX,.499,rootZ],[x,.497+height,z],.0018,twig,'herbs');
        instance(botanicalForms[boxIndex===1?3:2],containerPlant,x,.498+height,z,leafWidth,.042,
          leafWidth*.81,.38+containerRandom()*.99,a,(containerRandom()-.5)*.58,color,'perennial');
      }
    }
  }

  for (const [x,z,r,h] of [[.9,6.42,.73,.77],[2.65,7.34,.66,.54],[5.3,7.85,.86,1.04],[7.5,8.52,.91,.86],
    [10.8,7.61,.91,.85],[18.2,6.06,.53,1.10]]) {
    const base=groundHeight(x,z);
    for(let i=0;i<430;i++){
      const a=random()*6.283, t=random()*.91, spread=r*Math.sqrt(1-t*t)*(.32+random()*.68);
      const onBank=x<12;
      const fx=x+Math.sin(a)*spread, fz=z+Math.cos(a)*spread;
      const leafSize=.023+random()*.032;
      const y=onBank?groundHeight(fx,fz)+.035+t*h*(.33+.14*Math.sin(fx*3.5+fz)):Math.max(base,groundHeight(fx,fz))+.15+t*h;
      foliage(fx,y,fz,leafSize,.021,leafSize*.67,.49+random()*.41,'ivy',leafGeo);
    }
  }

  {
    const columns=192, rows=48;
    const field=document.createElement('canvas');
    field.width=columns;
    field.height=rows;
    const context=field.getContext('2d');
    const image=context.createImageData(columns,rows), pixels=image.data;
    const coverage=new Float32Array(columns*rows*3);
    const centre=new T.Vector3(), scale=new T.Vector3();
    function shadePatch(channel,x,y,rx,ry,strength) {
      const col=(x-stepRight)/bedWidth*columns-.5;
      const row=y*rows-.5;
      const spanX=rx/bedWidth*columns, spanY=ry*rows;
      for(let j=Math.max(0,Math.ceil(row-spanY));j<=Math.min(rows-1,Math.floor(row+spanY));j++) {
        const heightWeight=1-((j-row)/spanY)**2;
        for(let i=Math.max(0,Math.ceil(col-spanX));i<=Math.min(columns-1,Math.floor(col+spanX));i++) {
          const fade=Math.max(0,heightWeight-((i-col)/spanX)**2);
          coverage[(j*columns+i)*3+channel]+=strength*fade*fade;
        }
      }
    }
    for(const {geometry,group,instances} of bins.values()) {
      if(group!=='roseFoliage'&&group!=='terraceVines'&&group!=='terraceBlooms') continue;
      if(!geometry.boundingSphere) geometry.computeBoundingSphere();
      const bounds=geometry.boundingSphere;
      for(const [matrix] of instances) {
        centre.copy(bounds.center).applyMatrix4(matrix);
        scale.setFromMatrixScale(matrix);
        const {x,y,z}=centre;
        if(x<stepRight-.12||x>bedEnd+.12||y<.49) continue;
        const span=T.MathUtils.clamp(bounds.radius*Math.max(scale.x,scale.z),.016,.14);
        const height=y-.455, depth=z-bedFront;
        const weight=span*.43;
        shadePatch(2,x,(z-bedFront)/(bedBack-bedFront),.046+span*.85+.14*height,
          .079+span*.84,.14*span/(.051+.61*height*height));
        for(const [side,distance] of [[0,depth],[1,bedBack-z]]) {
          if(distance<-.22||distance>.33) continue;
          const projection=Math.max(.31,Math.min(.553,y-.69*distance-.075));
          const spanY=.085+span*.60+.30*Math.abs(distance);
          shadePatch(side,x,projection/bedRockHeight,.061+span*.71,spanY/bedRockHeight,
            weight/(.049+Math.abs(distance)*.53+height*.16));
        }
      }
    }
    for(let i=0;i<columns*rows;i++) {
      for(let c=0;c<3;c++) pixels[4*i+c]=Math.round(255*(1-Math.exp(-coverage[3*i+c])));
      pixels[4*i+3]=255;
    }
    context.putImageData(image,0,0);
    const contact=new T.CanvasTexture(field);
    contact.flipY=false;
    contact.minFilter=contact.magFilter;
    contact.generateMipmaps=false;
    plantShade.value=contact;
  }

  const lemonX=4.48, lemonZ=planterCopingZ, lemonSoil=planterCopingTop+.207;
  {
    const lemonPot=material('#e2aa09',{side:T.DoubleSide,roughness:.65});
    const potOutline=[[.084,0],[.090,.010],[.092,.029],[.110,.151],[.128,.175],
      [.133,.204],[.134,.221],[.130,.224],[.125,.222],[.122,.205],[.102,.045]];
    const lemonVessel=vesselBody(potOutline,.5);
    lemonVessel.name='Lemon pot';
    instance(lemonVessel,lemonPot,lemonX,planterCopingTop,lemonZ,1,1,1);
    instance(smoothRound,soil,lemonX,lemonSoil-.007,lemonZ,.121,.014,.121);
    shadeContact(lemonX,planterCopingTop,lemonZ,.29,.28);

    const leafForm=new T.PlaneGeometry(1,1,4,8);
    leafForm.rotateX(-Math.PI/2);
    const leafPoints=leafForm.attributes.position;
    for(let i=0;i<leafPoints.count;i++) {
      const t=leafPoints.getZ(i)+.5, across=leafPoints.getX(i)*2;
      const width=.018+.27*Math.sin(Math.PI*t)**.82*(1.12-.24*t);
      const rib=Math.sin(Math.PI*t);
      leafPoints.setXYZ(i,across*width*(1+.055*Math.sin(t*32+across)),.094*rib-.049*across**2*rib-.085*t*t,t);
    }
    leafForm.computeVertexNormals();
    const citrusLeaf=material('#ffffff',{map:pinnateMap,roughness:.56,side:T.DoubleSide,envMapIntensity:.22});
    const citrusBark=material('#746247',{roughness:.95});
    const citrusTwig=material('#677b47',{roughness:.87});
    const citrusPetal=material('#f9f4e3',{roughness:.83});
    const citrusPollen=material('#d4ad4c',{roughness:.92});

    const rindImage=document.createElement('canvas');
    rindImage.width=128; rindImage.height=64;
    const rindContext=rindImage.getContext('2d');
    const rindPixels=rindContext.createImageData(128,64);
    const rindNoise=randomSequence(44470587);
    for(let i=0;i<rindPixels.data.length;i+=4) {
      const grain=131+29*(rindNoise()-.5)-43*rindNoise()**7;
      rindPixels.data.set([grain,grain,grain,255],i);
    }
    rindContext.putImageData(rindPixels,0,0);
    const rindMap=new T.CanvasTexture(rindImage);
    const rind=material('#ffffff',{bumpMap:rindMap,bumpScale:.0013,roughness:.58,envMapIntensity:.21});
    const orangeForm=new T.SphereGeometry(1,18,12);
    const lemonForm=new T.SphereGeometry(1,22,14);
    const lemonPoints=lemonForm.attributes.position;
    for(let i=0;i<lemonPoints.count;i++) {
      const x=lemonPoints.getX(i), y=lemonPoints.getY(i), z=lemonPoints.getZ(i);
      const pucker=Math.abs(y)**8;
      const lobe=1+.026*Math.sin(16*Math.atan2(z,x)+7*y)*Math.sqrt(1-y*y);
      lemonPoints.setXYZ(i,x*lobe*(1+.13*y),y+.24*pucker*y,z*lobe*(1+.13*y));
    }
    lemonForm.computeVertexNormals();

    function growCitrus({x,y,z,seed,trunkHeight,spread,lemon,fruit}) {
      const grow=randomSequence(seed);
      const root=[x,y-.012,z], fork=[x+.014,y+trunkHeight*.78,z-.017], crown=[x+.025,y+trunkHeight,z+.009];
      rod(root,fork,lemon?.0125:.0095,citrusBark);
      rod(fork,crown,lemon?.009:.006,citrusBark);
      const green=lemon?['#394b29','#4e6432','#617847','#7c8d45']:['#365743','#456d45','#577f4d','#7d9556'];
      const fruitingBranches=[crown,fork];
      for(let arm=0;arm<9;arm++) {
        const heading=arm*2.39996+grow()*.52;
        const radius=spread*(.59+.42*grow())*(arm>5?.67:1);
        const rise=(lemon?.14:.24)*(arm>5?1.44:.51+.68*grow());
        const dx=Math.cos(heading)*radius,dz=Math.sin(heading)*radius;
        const start=arm%3===0?fork:crown;
        const branch=t=>[start[0]+dx*t,start[1]+rise*t+.046*Math.sin(Math.PI*t),start[2]+dz*t];
        const middle=branch(.52), end=branch(1);
        rod(start,middle,.0042,citrusBark);
        rod(middle,end,.0025,citrusTwig);
        fruitingBranches.push(middle,end);
        if(lemon&&arm===4) {
          const kink=[end[0]-.009,end[1]+.087,end[2]+.026];
          const tip=[end[0]-.036,end[1]+.205,end[2]+.014];
          rod(end,kink,.0025,citrusTwig);
          rod(kink,tip,.00165,citrusTwig);
          for(const [j,g] of [.12,.44,.76].entries()) {
            const origin=kink.map((v,k)=>T.MathUtils.lerp(v,tip[k],g));
            const length=.074-j*.012;
            plantInstance(leafForm,citrusLeaf,origin,[length,length,length],-.57-j*.23,heading+(j%2?1:-1)*.84,.26,green[2+j%2],'citrusFoliage');
          }
        }
        for(let shoot=0;shoot<4;shoot++) {
          const base=branch(.29+shoot*.225);
          const turn=heading+(shoot%2?1:-1)*(.46+.62*grow());
          const reach=.043+.056*grow();
          const tip=[base[0]+Math.cos(turn)*reach,base[1]+.028+.058*grow(),base[2]+Math.sin(turn)*reach];
          rod(base,tip,.00165,citrusTwig);
          for(let index=0;index<4;index++) {
            const t=.28+.23*index;
            const origin=base.map((value,k)=>T.MathUtils.lerp(value,tip[k],t));
            const az=Math.PI/2-turn+(index%2?1:-1)*(.65+.78*grow());
            const length=(lemon?.084:.076)+.055*grow();
            const tone=green[Math.min(3,Math.floor(grow()*3.53))];
            const pitch=(grow()-.70)*(lemon?1.66:2.2)-.18*t;
            plantInstance(leafForm,citrusLeaf,origin,[length*(lemon?1.17:.96),length,length],pitch,az,(grow()-.5)*.81,tone,'citrusFoliage');
          }
          if(shoot===2&&arm%2===0) {
            for(let petalIndex=0;petalIndex<5;petalIndex++) {
              const angle=petalIndex*2*Math.PI/5+heading;
              instance(ellipsoid,citrusPetal,tip[0]+Math.sin(angle)*.009,tip[1]+.005,tip[2]+Math.cos(angle)*.009,
                .0045,.0029,.0085,.19,angle,0,white,'citrusBlossoms');
            }
            instance(ellipsoid,citrusPollen,...tip,.0047,.0049,.0047,0,0,0,white,'citrusBlossoms');
          }
        }
      }
      fruit.forEach(([dx,dy,dz,radius,color],i)=>{
        const centre=[x+dx,y+dy,z+dz];
        const support=[centre[0]-.008,centre[1]+radius*(lemon?1.71:1.04),centre[2]+.006];
        const distance=p=>Math.hypot(p[0]-support[0],(p[1]-support[1])*.86,p[2]-support[2]);
        const anchor=fruitingBranches.reduce((closest,p)=>distance(p)<distance(closest)?p:closest);
        const attachment=anchor.map((value,k)=>T.MathUtils.lerp(value,support[k],.54)+(k===1?.036:0));
        rod(anchor,attachment,.0023,citrusTwig);
        rod(attachment,support,.0018,citrusTwig,'citrusFruit');
        if(!lemon) {
          const bearing=Math.atan2(support[0]-anchor[0],support[2]-anchor[2]);
          const length=.075+(i%3)*.008;
          for(const side of [-1,1]) {
            plantInstance(leafForm,citrusLeaf,attachment,[length,length,length],-.35+side*.24,
              bearing+side*.93,side*.30,green[(i+2)%green.length],'citrusFoliage');
          }
        }
        instance(lemon?lemonForm:orangeForm,rind,...centre,radius,radius*(lemon?1.37:.88),radius,
          (i%2?.24:-.12),i*1.93,(i%3-1)*.12,color,'citrusFruit');
        instance(ellipsoid,citrusTwig,...support,.0046,.0023,.0046,0,0,0,white,'citrusFruit');
      });
    }

    growCitrus({x:lemonX,y:lemonSoil,z:lemonZ,trunkHeight:.35,spread:.25,seed:587,lemon:true,
      fruit:[[.027,.255,.159,.041,'#f3d027'],[-.038,.283,.133,.035,'#c7af2b']]});
    const orangeX=12.02, orangeZ=4.18;
    growCitrus({x:orangeX,y:planterSoil,z:orangeZ,trunkHeight:.405,spread:.218,seed:4447,lemon:false,
      fruit:[[-.12,.52,.11,.029,'#ed7820'],[-.19,.43,.037,.023,'#f38a20'],
        [.037,.492,.168,.034,'#f58920'],[.11,.61,.087,.033,'#f58f1b'],[.176,.464,.051,.028,'#df6c12'],
        [.16,.38,.14,.030,'#de7417'],[-.09,.40,.157,.028,'#eb951e'],[-.122,.34,.12,.021,'#d7ad32'],
        [.025,.515,-.136,.027,'#ec7c20'],[.154,.427,-.116,.025,'#e9771a']]});
    const support=material('#557249',{roughness:.91});
    rod([orangeX-.081,planterSoil-.01,orangeZ+.047],
      [orangeX-.058,planterSoil+.53,orangeZ+.016],.0042,support);
    shadeContact(orangeX,planterSoil,orangeZ,.29,.26);
  }

  const bankSprigs=randomSequence(74438);
  for(const [x,z,count] of [[4.7,5.08,3],[6.46,5.43,4],[8.65,5.04,3],[10.23,5.48,3]]) {
    for(let i=0;i<count;i++) {
      const px=x+(bankSprigs()-.5)*.49,pz=z+(bankSprigs()-.5)*.20+terraceBankOffset(px);
      const sprig=new T.Mesh(forms[(i+2)%forms.length],plantFinish);
      sprig.position.set(px,groundHeight(px,pz)-.008,pz);
      sprig.rotation.set(-.42+bankSprigs()*.57,bankSprigs()*6.28,(bankSprigs()-.5)*.66);
      sprig.scale.setScalar(.24+bankSprigs()*.36);
      sprig.receiveShadow=true;
      detailedPlants.add(sprig);
    }
  }

  await yieldBuild();
  const scrubRandom=randomSequence(32719);
  for(let i=0;i<1320;i++) {
    const x=.14+scrubRandom()*(site.width-.30), z=bankToe(x)-.06+scrubRandom()*2.49;
    if(onStair(x,z,.11)||inLawnBed(x,z,.04)) continue;
    const front=z<bankToe(x)+.67+.27*Math.sin(x*2.7)+.09*Math.sin(x*6.4);
    const r=front?.024+scrubRandom()*.056:.044+scrubRandom()*.075;
    if(front) continue;
    const depth=r*(.65+scrubRandom()*.35), localSlope=(groundHeight(x,z+.075)-groundHeight(x,z-.075))/.15;
    const raised=.001+scrubRandom()*(front?.044:.074), shade=.75+scrubRandom()*.22;
    instance(thickets[front?0:1],thicket,x,groundHeight(x,z)+raised,z,r,front?.026:.056,depth,-Math.atan(localSlope),
      (scrubRandom()-.5)*.49,(scrubRandom()-.5)*.41,tint.setRGB(shade,shade,shade),front?'livingBank':'upperUnderstory');
  }
  function plantAttribute(values, size, packed) {
    if (!packed) return new T.Float32BufferAttribute(values, size);
    const array = new Uint16Array(values.length);
    for (let i = 0; i < values.length; i++) {
      array[i] = Math.round(Math.max(0, Math.min(1, Math.fround(values[i]))) * 65535);
    }
    return new T.BufferAttribute(array, size, true);
  }

  function plantMesh(data,finish,parent=scene,packed=false) {
    const meshGeo=new T.BufferGeometry();
    meshGeo.setAttribute('position',new T.Float32BufferAttribute(data.positions,3));
    meshGeo.setAttribute('color',plantAttribute(data.colors,3,packed));
    if(data.uv) meshGeo.setAttribute('uv',plantAttribute(data.uv,2,packed));
    meshGeo.setIndex(data.indices);
    const normals=plantNormals(meshGeo.attributes.position.array,meshGeo.index.array);
    meshGeo.setAttribute('normal',new T.BufferAttribute(normals,3));
    const mesh=new T.Mesh(meshGeo,finish);
    mesh.receiveShadow=true;
    parent.add(mesh);
    return meshGeo;
  }

  const sprout=randomSequence(3917247);
  const runnerBed=()=>({positions:[],colors:[],indices:[],uv:[],cohorts:Array.from({length:4},()=>[])});
  const terraceRunners=runnerBed(), stairRunners=runnerBed();
  const greenLeaves=['#263b2d','#344635','#445a3e','#576749','#687957','#808769','#a0a785'].map(value=>new T.Color(value));
  const exposedLeaf=new T.Color('#b5beb1'), faceColor=new T.Color();
  const youngLeaf=new T.Color('#9caa78');
  const faceLeaves=['#303831','#3f4840','#4b564c','#586557','#6c7768','#818d7f','#a2ac9e'].map(value=>new T.Color(value));
  const stemColor=new T.Color('#605e45');

  function ivyVertex(runners,x,y,z,color,light,u=.12,v=.83) {
    const index=runners.positions.length/3;
    runners.positions.push(x,y,z);
    runners.uv.push(u,v);
    runners.colors.push(color.r*light,color.g*light,color.b*light);
    return index;
  }

  function ivyCrown(x) {
    const shoulder=1.38+.10*Math.sin(x*1.13)+.044*Math.sin(x*3.2);
    return shoulder+.28*Math.exp(-((x-9.3)**2)/1.75);
  }

  function ivyHem(x) {
    const trailing=Math.exp(-((x-9.98)**2)/.63)+.69*Math.exp(-((x-6.78)**2)/.24)
      +1.88*Math.exp(-((x-8.80)**2)/.49);
    return -.11-.15*trailing+.045*Math.sin(x*2.81)+.031*Math.sin(x*7.4+.61);
  }

  function ivyEdgeOpening(x,depth) {
    const seam=x+.21*Math.sin(x*1.23+depth*2.7)+depth*(.41+.36*Math.sin(x*1.07));
    const openings=.46*Math.sin(seam*3.48)+.32*Math.cos(seam*6.21-.7)
      +.22*Math.sin(seam*12.7-depth*6.4);
    return T.MathUtils.smoothstep(openings,.16,.79);
  }

  function ivyLobe(x,depth) {
    const sweep=x+.32*depth+.19*Math.sin(1.43*x+1.79*depth);
    return T.MathUtils.smoothstep(.55*Math.cos(sweep*3.23-.63)+.28*Math.sin(sweep*5.91)
      +.17*Math.cos(x*10.4-1.6*depth),-.52,.67);
  }

  function ivyFootShift(x,depth,lobe) {
    const hemWeight=1-T.MathUtils.smoothstep(depth,-.08,1.30);
    return hemWeight*(.019-.079*lobe+.035*Math.sin(x*7.11+depth));
  }

  function ivyShoulder(x,depth) {
    const axis=x+.24*depth+.10*Math.sin(x*2.7+2.3*depth);
    const outer=.89*Math.exp(-((axis-6.02)**2)/.39)+.62*Math.exp(-((axis-7.94)**2)/.17);
    const center=Math.exp(-((axis-9.17)**2)/.48)+.87*Math.exp(-((axis-10.65)**2)/.29);
    const arch=Math.exp(-((depth-.88-.11*Math.sin(x*3.47))**2)/.37);
    return (outer+center)*arch;
  }

  function ivyDrape(x,depth) {
    const channel=.5+.5*Math.sin(x*4.85+.89*Math.sin(x*1.8)+depth*1.8);
    const hem=ivyHem(x)-.083*channel;
    const edge=T.MathUtils.smoothstep(depth,hem-.10,hem+.29);
    const crown=1-T.MathUtils.smoothstep(depth,.72,ivyCrown(x));
    const lobe=ivyLobe(x,depth);
    const shoulder=T.MathUtils.smoothstep(depth,-.06,.65);
    const grain=.5+.5*Math.sin(x*24.6+depth*6.3+1.9*Math.sin(x*4.2+depth*2.0));
    const ribs=T.MathUtils.smoothstep(grain,.39,.87);
    return .135*ivyShoulder(x,depth)+edge*crown*(.009+shoulder*(.041*channel+.081*lobe*lobe+.026*ribs*(.61+.39*lobe)));
  }

  const undergrowth=material('#b5bdaf',{map:ivyFloor,vertexColors:true,roughness:1,envMapIntensity:.12});
  undergrowth.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{winterCover,seasonalLitter,deadLeaves:{value:leafMouldMap}});
    shader.vertexShader='attribute float density; varying float leafCover; varying vec3 bankPos,bankNormal;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n leafCover=density; bankPos=position; bankNormal=normal;');
    shader.fragmentShader='varying float leafCover; varying vec3 bankPos,bankNormal; uniform float winterCover, seasonalLitter; uniform sampler2D deadLeaves;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>',`
        vec3 p=bankPos*1.53;
        vec3 w=pow(abs(normalize(bankNormal)),vec3(5.));
        w/=max(.001,w.x+w.y+w.z);
        vec3 leaf=texture2D(map,p.zy).rgb*w.x+texture2D(map,p.xz).rgb*w.y+texture2D(map,p.xy).rgb*w.z;
        if(leafCover+min(.46,2.4*leaf.g) < .44+.19*winterCover) discard;
        float value=dot(leaf,vec3(.23,.66,.11));
        float ridge=.072*sin(bankPos.x*3.6+1.4*bankPos.z)+.048*sin(bankPos.x*9.3);
        float crown=smoothstep(1.13,1.82,bankPos.y+ridge);
        float autumn=smoothstep(.42,.91,seasonalLitter)*(1.0-winterCover);
        float wax=smoothstep(.036,.16,value);
        float dry=seasonalLitter*(1.0-winterCover);
        float bend=2.4*sin(p.x*5.1+p.y*1.6)+.76*cos(p.z*5.9-p.y*4.4);
        float strand=.61+.25*sin(p.x*26.7+p.y*2.8+bend)+.15*cos(p.x*43.2-p.z*3.4+bend);
        float fray=mix(1.0,.77+.38*strand,(1.0-crown)*(.44+.56*w.z));
        float cluster=sin(p.x*3.72+p.z*2.04+sin(p.x*1.21-p.y*1.4))*.61
          +sin(p.x*7.66-p.y*6.37+p.z*2.18)*.39;
        float overlap=smoothstep(-.28,.76,cluster+.37*(strand-.5));
        vec3 silver=vec3(1.04,1.09,1.02)*value;
        vec3 foliage=mix(leaf,silver,.33+.23*dry)*vec3(1.24,1.33,1.33);
        foliage*=(.84+.69*wax)*(.88+.43*crown);
        foliage+=wax*vec3(.009,.014,.013)*(.68+.64*crown);
        vec3 litter=texture2D(deadLeaves,vec2(p.x-.32*p.z,.59*p.z+.82*p.y)*.71).rgb;
        float caught=smoothstep(.013,.085,litter.r-litter.g)*smoothstep(.055,.18,litter.r);
        foliage*=fray*(.92+dry*.16+crown*(.43+dry*.38));
        foliage=mix(foliage,vec3(1.04,1.08,.96)*value*2.41,crown*(.20+.31*dry));
        foliage*=mix(vec3(.76,.82,.78),vec3(1.13,1.16,1.08),overlap);
        foliage*=1.0+.16*(1.0-dry)*(1.0-winterCover)*(.49+.51*overlap);
        float underCanes=smoothstep(.35,.76,strand)*(.44+.56*w.z);
        foliage*=mix(vec3(.79,.82,.79),vec3(1.05,1.04,1.01),underCanes);
        float oldFace=1.0-smoothstep(9.74,10.34,bankPos.x);
        foliage*=mix(vec3(1.0),vec3(1.55,1.37,1.39)+(.68*overlap+.37*crown),autumn);
        float exposedShoulder=oldFace*(.36+.64*smoothstep(.52,1.25,bankPos.y+ridge));
        foliage*=1.0+autumn*.52*exposedShoulder;
        foliage+=wax*autumn*mix(vec3(.023,.026,.023),vec3(.054,.063,.071),exposedShoulder)*(.38+.62*overlap);
        float pocket=.52+.26*sin(p.x*2.3+p.z*1.6)+.19*sin(p.y*8.-p.x*3.1);
        float accumulation=dry*caught*pocket*(.72+.79*crown);
        diffuseColor.rgb*=mix(foliage,litter*vec3(3.08,2.68,2.30),accumulation);
      `);
    receiveCanopyLight(shader);
  };
  await yieldBuild();
  const lowerCanopy=new T.PlaneGeometry(1,1,152,34);
  lowerCanopy.rotateX(-Math.PI/2);
  const canopyPoints=lowerCanopy.attributes.position;
  const densities=[], canopyColors=[];
  for(let i=0;i<canopyPoints.count;i++) {
    if ((i & 63) === 0) await yieldBuild();
    const x=.09+(canopyPoints.getX(i)+.5)*12.48;
    const depth=-.24+(canopyPoints.getZ(i)+.5)*2.77;
    const lobe=ivyLobe(x,depth);
    const z=drapeToe(x)+depth+ivyFootShift(x,depth,lobe);
    const fold=ivyDrape(x,depth);
    const hem=ivyHem(x);
    const crown=ivyCrown(x);
    const opening=ivyEdgeOpening(x,depth);
    const overflow=Math.exp(-((x-8.80)**2)/.44)*(1-T.MathUtils.smoothstep(depth,.05,.32));
    const cut=-.005+(.30-.14*overflow)*opening+.048*Math.sin(x*11.7-depth*2.7);
    const cover=T.MathUtils.smoothstep(depth,hem+cut-.10,hem+cut+.16)*(1-T.MathUtils.smoothstep(depth,crown-.21,crown+.22))
      *(1-T.MathUtils.smoothstep(x,11.38,12.51));
    const cleft=.47*Math.sin(x*4.8+depth*4.6+.9*Math.sin(x*2.7))+.32*Math.sin(x*8.6-depth*6.7)+.21*Math.sin(x*17+depth*13);
    const density=inLawnBed(x,z,.10)?0:cover*(.73+.18*lobe-.25*T.MathUtils.smoothstep(cleft,.29,.88));
    densities.push(density-.16-.19*opening*(1-T.MathUtils.smoothstep(depth,.24,.89)));
    const y=vergeSurface(x,z)+.004+fold*(.30+.24*density);
    canopyPoints.setXYZ(i,x,y,z);
    const seam=x+.29*depth+.10*Math.sin(x*2.7+depth*2.3);
    const hollow=(Math.exp(-((seam-8.40)**2)/.082)+.85*Math.exp(-((seam-9.83)**2)/.11))
      *Math.exp(-((depth-.61)**2)/.39);
    const shade=(.72+.21*density+.49*fold+.13*Math.sin(x*5.3-depth*3.7))*(1-.42*hollow);
    const sunlitBase=Math.exp(-((x-6.94)**2)/.88)*(1-T.MathUtils.smoothstep(depth,.10,.53));
    const exposure=1+.39*sunlitBase;
    canopyColors.push(shade*.94*exposure,shade*exposure,shade*.92*(1+.25*sunlitBase));
  }
  lowerCanopy.setAttribute('density',new T.Float32BufferAttribute(densities,1));
  lowerCanopy.setAttribute('color',new T.Float32BufferAttribute(canopyColors,3));
  lowerCanopy.computeVertexNormals();
  canopyReceivers.add(undergrowth);
  const ivyUnderlay=new T.Mesh(lowerCanopy,undergrowth);
  ivyUnderlay.receiveShadow=true;
  scene.add(ivyUnderlay);

  function ivyLeafBlade(runners,node,bearing,length,width,gradientX,gradientZ,roll,pitch,color,light,indices,tile) {
    const dx=Math.cos(bearing), dz=Math.sin(bearing);
    const rise=gradientX*dx+gradientZ*dz;
    const run=1/Math.hypot(1,rise), invNormal=1/Math.hypot(1,gradientX,gradientZ);
    const nx=-gradientX*invNormal, ny=invNormal, nz=-gradientZ*invNormal;
    const bx=run*(rise*nz-dz*ny), by=run*(dz*nx-dx*nz), bz=run*(dx*ny-rise*nx);
    function blade(u,v,fold,shade) {
      const along=(u-.075)*length*1.16, across=(v-.5)*width*1.38;
      const forward=along*run;
      const relief=pitch*along+roll*across+width*fold;
      return ivyVertex(runners,node.x+dx*forward+bx*across+nx*relief,node.y+rise*forward+by*across+ny*relief,
        node.z+dz*forward+bz*across+nz*relief,color,light*shade,
        (tile%3+.008+.984*u)/3,(2-Math.floor(tile/3)+.008+.984*v)/3);
    }
    const base=blade(0,0,-.055,.79);
    blade(1,0,-.20,.85);
    blade(1,1,-.12,.94);
    blade(0,1,-.09,.84);
    const ridge=blade(.40,.49,.18,1.11);
    indices.push(ridge,base+1,base,ridge,base+2,base+1,ridge,base+3,base+2,ridge,base,base+3);
  }

  const cascades=[[2.7,1.08,.70],[4.5,.90,-.60],[5.4,1.28,.95],[7.5,1.10,.70],
    [8.85,1.35,-.85],[10.1,.98,.85],[11.3,1.29,-.65]];
  const scatteredRoots=1130, hangingRoots=260;
  for(let root=0;root<scatteredRoots+hangingRoots;root++) {
    if ((root & 63) === 0) await yieldBuild();
    const cascade=root>=scatteredRoots?cascades[root%cascades.length]:null;
    const spread=(sprout()+sprout()-1);
    const rootX=cascade?cascade[0]+spread*.50:.13+(root+sprout())/scatteredRoots*12.47;
    const pendant=root%5===0 || cascade!==null;
    const rootDepth=cascade?cascade[1]+spread*.21+(sprout()-.5)*.23:
      pendant?.43+.21*Math.sin(rootX*4.6)+.21*sprout():.05+sprout()*(ivyCrown(rootX)+.19);
    const depthLimit=ivyHem(rootX)-.047-.28*sprout();
    const gap=.53*Math.sin(rootX*3.2-rootDepth*3.9)+.32*Math.sin(rootX*9.1+rootDepth*8.6)+.15*Math.sin(rootX*17-rootDepth*8.8);
    if(sprout()<T.MathUtils.smoothstep(rootX,11.38,12.58) || (!cascade && gap>.56 && sprout()<.58)) continue;
    const phase=pendant?rootX*4.5:sprout()*Math.PI*2;
    const heading=cascade?(cascade[2]>0?-.30:-Math.PI+.30):-1.52+.63*Math.sin(rootX*2.7+rootDepth*2.2)+.47*Math.sin(rootX*6.8-rootDepth*4.3);
    const depthLayer=cascade?1.32+.41*sprout():pendant?.94+.30*sprout():.61+.48*sprout();
    const family=T.MathUtils.clamp(Math.floor(1.12*depthLayer+sprout()*3.8+1.36*T.MathUtils.smoothstep(rootDepth,.54,1.43)+.69*Math.sin(rootX*2.08+rootDepth*.73)),0,6);
    const lobe=ivyLobe(rootX,rootDepth);
    const leafSize=(.024+.022*sprout())*(cascade?1.02+.32*sprout():.71+.30*lobe);
    const rootZ=drapeToe(rootX)+rootDepth;
    const cohort=Math.floor(sprout()*4);
    const indices=terraceRunners.cohorts[cohort];
    function grow(x,z,direction,count,step,lateral) {
      let previous=-1;
      const fork=3+Math.floor(sprout()*(count-4));
      const side=sprout()<.5?-1:1;
      for(let j=0;j<count;j++) {
        const depth=z-drapeToe(x);
        if(depth<depthLimit || x<.09 || x>12.59 || inLawnBed(x,z,.075)) break;
        const localLobe=ivyLobe(x,depth);
        const leafZ=z+ivyFootShift(x,depth,localLobe);
        const ground=vergeSurface(x,leafZ);
        const slope=(vergeSurface(x,z+.036)-vergeSurface(x,z-.036))/.072;
        const slopeX=(vergeSurface(x+.036,leafZ)-vergeSurface(x-.036,leafZ))/.072;
        const leafSlope=(vergeSurface(x,leafZ+.036)-vergeSurface(x,leafZ-.036))/.072;
        const swag=cascade?.012+.046*Math.sin(Math.PI*j/(count-1)):0;
        const lift=.009+depthLayer*ivyDrape(x,depth)+swag;
        const y=ground+lift, dx=Math.cos(direction), dz=Math.sin(direction);
        const radius=(lateral?.0014:.0021)*(1-.55*j/count);
        if(j%3===0 || j===fork || j===count-1) {
          const stem=ivyVertex(terraceRunners,x-dz*radius,y,leafZ+dx*radius,stemColor,.69);
          ivyVertex(terraceRunners,x+dz*radius,y+.001,leafZ-dx*radius,stemColor,.86);
          if(previous>=0) indices.push(previous,previous+1,stem,stem,previous+1,stem+1);
          previous=stem;
        }
        if(!lateral && j===fork) grow(x,z,direction+side*(.83+.48*sprout()),5+Math.floor(sprout()*5),step*.78,true);
        const bearing=direction+side*(j%2?1:-1)*(.72+.81*sprout());
        const length=leafSize*(.70+.71*sprout())*(1-.26*j/count)*(lateral?.80:1);
        const tintIndex=sprout()<.22?Math.floor(sprout()*7):family;
        const crestRipples=.18*Math.sin(x*3.6+1.4*depth)+.10*Math.sin(x*9.3);
        const crownLight=T.MathUtils.smoothstep(depth+.13*lobe+crestRipples,.73,1.40);
        const sunlight=T.MathUtils.smoothstep(.52*Math.sin(x*5.7+1.1*depth)+.48*Math.sin(x*2.1-3.8*depth),-.28,.79);
        const mature=cascade?greenLeaves[Math.min(5,tintIndex)]:faceLeaves[tintIndex];
        const color=faceColor.copy(mature).lerp(exposedLeaf,crownLight*(cascade?.07+.10*sunlight:.09+.19*sunlight))
          .lerp(youngLeaf,crownLight*(cascade?.16:.26)*sunlight);
        const shade=(.51+.16*localLobe+(cascade?.33:.57)*crownLight+.19*sunlight+.12*depthLayer)
          *(.90+.20*sprout())*(cascade?.84+.09*sunlight:1.0);
        ivyLeafBlade(terraceRunners,{x,y:y+.003,z:leafZ},bearing,length,length*(.67+.34*sprout()),slopeX*.82,leafSlope*(.64+.14*sprout()),
          (sprout()-.5)*.81,(sprout()-.51)*.65,color,shade,indices,Math.floor(sprout()*7));
        direction+=.08*Math.sin(phase+j*.58)+(sprout()-.5)*.28;
        if(cascade && !lateral) {
          const bend=T.MathUtils.smoothstep(j/count,.17,.94);
          const across=cascade[2]*(1.18-1.10*bend);
          direction=T.MathUtils.lerp(direction,Math.atan2(-.34-.82*bend,across),.31);
        } else if(pendant && !lateral) direction=T.MathUtils.lerp(direction,-1.47+.28*Math.sin(rootX*2.4),.15);
        x+=dx*step;
        z+=dz*step/Math.hypot(1,slope);
        if(cascade && !lateral) z+=drapeToe(x)-drapeToe(x-dx*step);
      }
    }
    grow(rootX,rootZ,heading+(sprout()-.5)*(pendant?.43:1.55),(cascade?30:pendant?20:9)+Math.floor(sprout()*8),(cascade?.045:.024)+.018*sprout(),false);
  }
  const fringeGrowth=randomSequence(4821067);
  const pendantTones=['#57664d','#758269','#65755f','#87937a','#536253'].map(tone=>new T.Color(tone));
  for(let crown=0;crown<41;crown++) {
    if ((crown & 63) === 0) await yieldBuild();
    const center=.40+(crown+fringeGrowth()*.66)/41*11.36;
    const span=.08+.21*fringeGrowth(), fall=.56+.74*fringeGrowth();
    const drift=(fringeGrowth()-.5)*.61+.09*Math.sin(center*1.17);
    const count=3+Math.floor(fringeGrowth()*5);
    for(let strand=0;strand<count;strand++) {
      const offset=2*fringeGrowth()-1;
      const root=center+offset*span, depth=.84+.34*fringeGrowth();
      const tip=Math.max(ivyHem(root)-.03,depth-fall*(1-.38*offset*offset)*(.74+.34*fringeGrowth()));
      const phase=fringeGrowth()*Math.PI*2;
      const bow=.025+.092*fringeGrowth(), size=.035+.024*fringeGrowth();
      const tone=pendantTones[Math.floor(fringeGrowth()*pendantTones.length)];
      const joints=13+Math.floor(fringeGrowth()*8), indices=terraceRunners.cohorts[strand%4];
      let last=-1;
      for(let node=0;node<joints;node++) {
        const t=node/(joints-1), arch=Math.sin(Math.PI*t);
        const x=root+drift*t+offset*.15*arch+.057*Math.sin(phase+t*5.4)*arch;
        const d=T.MathUtils.lerp(depth,tip,t);
        const z=drapeToe(x)+d+ivyFootShift(x,d,ivyLobe(x,d));
        if(inLawnBed(x,z,.12)) break;
        const slopeX=(vergeSurface(x+.03,z)-vergeSurface(x-.03,z))/.06;
        const slopeZ=(vergeSurface(x,z+.03)-vergeSurface(x,z-.03))/.06;
        const normalLength=Math.hypot(1,slopeX,slopeZ);
        const separation=.021+ivyDrape(x,d)*1.13+bow*arch;
        const px=x-slopeX*separation/normalLength, pz=z-slopeZ*separation/normalLength;
        const y=vergeSurface(x,z)+separation/normalLength;
        const radius=.0027*(1-.66*t);
        const stem=ivyVertex(terraceRunners,px-radius,y,pz,stemColor,.99);
        ivyVertex(terraceRunners,px+radius,y+.001,pz,stemColor,1.08);
        if(last>=0) indices.push(last,last+1,stem,stem,last+1,stem+1);
        last=stem;
        const bearing=-1.52+(node%2===0?1:-1)*(.59+.64*fringeGrowth());
        const length=size*(.87+.34*fringeGrowth())*(1-.33*t);
        ivyLeafBlade(terraceRunners,{x:px,y:y+.002,z:pz},bearing,length,length*.85,slopeX*.82,slopeZ*.67,
          (fringeGrowth()-.5)*.84,.12+.30*fringeGrowth(),tone,.94+.30*fringeGrowth(),indices,Math.floor(fringeGrowth()*7));
      }
    }
  }

  const trailingCanes=randomSequence(9531402);
  const oldCanes=['#574e3a','#655642','#6f654c','#6a674c'].map(value=>new T.Color(value));
  for (const [center,side,reach] of [[2.24,1,1.17],[3.77,-1,1.44],[5.49,1,1.21],[6.68,-1,1.44],
    [7.95,-1,1.44],[8.85,1,1.68],[10.23,-1,1.28],[11.52,1,1.24]]) {
    for(let twig=0;twig<(reach>1.49?42:25);twig++) {
      const root=center+(trailingCanes()+trailingCanes()-1)*.92;
      const start=.75+trailingCanes()*.65;
      const run=reach*(.54+.52*trailingCanes()), slope=side*(.04+trailingCanes()*.67);
      const phase=trailingCanes()*Math.PI*2, length=.014+trailingCanes()*.026;
      const tintIndex=Math.floor(trailingCanes()*4);
      const indices=terraceRunners.cohorts[twig%4];
      const joints=10+Math.floor(trailingCanes()*12);
      let before=-1;
      for(let node=0;node<joints;node++) {
        const f=node/(joints-1), depth=start-run*f;
        const x=root+slope*f*f+.078*Math.sin(phase+f*7.2)*f;
        const z=drapeToe(x)+depth+ivyFootShift(x,depth,ivyLobe(x,depth));
        if(x<.06||x>12.30||depth<ivyHem(x)-.30||inLawnBed(x,z,.075)) break;
        const overhang=Math.sin(Math.PI*f)*.016;
        const y=vergeSurface(x,z)+.011+ivyDrape(x,depth)*(1.08+.22*f)+overhang;
        const stemRadius=(.0011+.0008*tintIndex)*(1-.65*f);
        const cane=ivyVertex(terraceRunners,x-stemRadius,y,z,oldCanes[tintIndex],.81,.165,.831);
        ivyVertex(terraceRunners,x+stemRadius,y+.001,z,oldCanes[tintIndex],1.03,.168,.831);
        if(before>=0) indices.push(before,before+1,cane,cane,before+1,cane+1);
        before=cane;
        if(trailingCanes()<.31+.32*f) continue;
        const dx=(vergeSurface(x+.029,z)-vergeSurface(x-.029,z))/.058;
        const dz=(vergeSurface(x,z+.029)-vergeSurface(x,z-.029))/.058;
        const spray=-1.52+(node%2===0?1:-1)*(.68+.54*trailingCanes())+slope*.52;
        const leaf=length*(1.15-.51*f)*(.80+.41*trailingCanes());
        ivyLeafBlade(terraceRunners,{x,y:y+.002,z},spray,leaf,leaf*.68,dx,dz,
          (trailingCanes()-.5)*.81,.11+.43*trailingCanes(),greenLeaves[1+tintIndex],.82+.24*trailingCanes(),
          indices,Math.floor(trailingCanes()*7));
      }
    }
  }

  const wanderingIvy=randomSequence(3247829);
  for(const [center,spread,trail] of [[2.10,.44,.28],[3.57,.58,.38],[4.93,.36,.19],
    [6.24,.57,.45],[7.38,.38,.28],[8.49,.57,.36],[9.63,.37,.31],[10.61,.44,.42],[11.27,.23,.23]]) {
    for(let root=0;root<8;root++) {
      const sway=wanderingIvy()-.5;
      const start=center+(wanderingIvy()-.5)*spread*2;
      const depth=.35+.58*wanderingIvy();
      const tip=ivyHem(start)-trail*(.40+.60*wanderingIvy());
      const phase=2*Math.PI*wanderingIvy();
      const leafSize=.032+.045*wanderingIvy()**1.12;
      const nodes=10+Math.floor(wanderingIvy()*6);
      const indices=terraceRunners.cohorts[root%4];
      const tone=greenLeaves[1+Math.floor(wanderingIvy()*5)];
      let last=-1;
      for(let node=0;node<nodes;node++) {
        const t=node/(nodes-1);
        const x=start+sway*.59*t+.064*Math.sin(phase+t*5.58)*Math.sin(Math.PI*t);
        const d=T.MathUtils.lerp(depth,tip,t);
        const z=drapeToe(x)+d+ivyFootShift(x,d,ivyLobe(x,d));
        if(inLawnBed(x,z,.12)) break;
        const surface=vergeSurface(x,z);
        const y=surface+.009+ivyDrape(x,d)*1.13+.027*Math.sin(Math.PI*t);
        const radius=.0023*(1-.63*t);
        const stem=ivyVertex(terraceRunners,x-radius,y,z,stemColor,.82+.12*wanderingIvy());
        ivyVertex(terraceRunners,x+radius,y+.001,z,stemColor,.92);
        if(last>=0) indices.push(last,last+1,stem,stem,last+1,stem+1);
        last=stem;
        const dx=(vergeSurface(x+.029,z)-vergeSurface(x-.029,z))/.058;
        const dz=(vergeSurface(x,z+.029)-vergeSurface(x,z-.029))/.058;
        const bearing=-1.52+(node%2===0?1:-1)*(.58+.67*wanderingIvy());
        const length=leafSize*(.70+.53*wanderingIvy())*(1-.29*t);
        ivyLeafBlade(terraceRunners,{x,y:y+.002,z},bearing,length,length*(.66+.22*wanderingIvy()),
          dx,dz,(wanderingIvy()-.5)*.8,(wanderingIvy()-.34)*.59,tone,.80+.36*wanderingIvy(),
          indices,Math.floor(wanderingIvy()*7));
      }
    }
  }

  const shoulderGrowth=randomSequence(9064137);
  for(const [center,span,reach] of [[5.02,.57,.53],[7.35,.76,.41],[8.95,.49,.59],[10.23,.73,.47],[11.23,.35,.32]]) {
    for(let root=0;root<22;root++) {
      const across=(shoulderGrowth()-.5)*2;
      const start=center+across*span;
      const crest=ivyCrown(start);
      const depth=crest-.29+.19*shoulderGrowth();
      const run=reach*(.54+.46*shoulderGrowth())*(1-.48*across**2);
      const bend=(shoulderGrowth()-.5)*.51;
      const tone=faceLeaves[1+Math.floor(shoulderGrowth()*5)];
      const size=.023+.020*shoulderGrowth();
      const indices=terraceRunners.cohorts[root%4];
      for(let node=0;node<8;node++) {
        const along=node/7, x=start+bend*along;
        const d=depth+along*run;
        const z=drapeToe(x)+d;
        if(z>stoneFront(x)-.10||inLawnBed(x,z,.075)) break;
        const y=vergeSurface(x,z)+.011+.023*Math.sin(Math.PI*along)+ivyDrape(x,d)*.72;
        const dx=(vergeSurface(x+.034,z)-vergeSurface(x-.034,z))/.068;
        const dz=(vergeSurface(x,z+.034)-vergeSurface(x,z-.034))/.068;
        const length=size*(.87+.34*shoulderGrowth())*(1-.27*along);
        const bearing=1.5+(node%2===0?1:-1)*(.59+.64*shoulderGrowth());
        ivyLeafBlade(terraceRunners,{x,y,z},bearing,length,length*.84,dx,dz,
          (shoulderGrowth()-.5)*.74,(shoulderGrowth()-.5)*.48,tone,.91+.33*shoulderGrowth(),
          indices,Math.floor(shoulderGrowth()*7));
      }
    }
  }

  const crownGrass=randomSequence(2605639203);
  for(let patch=0;patch<42;patch++) {
    const x=.47+(patch+crownGrass())/42*11.33;
    const ridge=drapeToe(x)+ivyCrown(x);
    const z=Math.min(stoneFront(x)-.19,ridge+.05+crownGrass()*.50);
    const reach=.17+.32*crownGrass();
    const color=tint.set('#87915c').multiplyScalar(.69+.26*crownGrass());
    const count=5+Math.floor(crownGrass()*9);
    for(let i=0;i<count;i++) {
      const angle=i*2.39996+.87*crownGrass(), spread=reach*Math.sqrt(crownGrass());
      const px=x+Math.sin(angle)*spread,pz=z+Math.cos(angle)*spread*.49;
      if(px<.03||pz>stoneFront(px)-.06) continue;
      const rise=.029+.076*crownGrass()**1.57;
      instance(lawnTuft,lawnShoot,px,vergeSurface(px,pz)-.002,pz,.008,rise,.013,
        (crownGrass()-.5)*.47,angle,(crownGrass()-.5)*.35,color,'grass');
    }
  }
  const stairAtlas=randomSequence(2397189285);
  const vergeShoots=randomSequence(84621);
  for(let root=0;root<670;root++) {
    if ((root & 63) === 0) await yieldBuild();
    const z=4.14+vergeShoots()*5.61;
    const landing=T.MathUtils.smoothstep(z,7.37,8.06);
    const center=17.58-.24*T.MathUtils.smoothstep(z,8.20,10.06)+.068*Math.sin(z*4.85);
    const side=vergeShoots()<.19?1:-1;
    const edge=T.MathUtils.lerp(side>0?site.stair.right:site.stair.left,center+side*.37,landing);
    const spread=side>0?.23:1.75+.48*Math.sin(z*1.45);
    let x=edge+side*(.015+spread*vergeShoots()**1.29), depth=z;
    const patch=.51+.24*Math.sin(x*6.31+depth*4.11)+.16*Math.sin(x*2.87-depth*3.79);
    if(vergeShoots()>patch*(1-.65*T.MathUtils.smoothstep(z,8.87,9.75))) continue;
    const direction=vergeShoots()*Math.PI*2;
    const size=.033+.029*vergeShoots(), nodes=4+Math.floor(vergeShoots()*6);
    const indices=stairRunners.cohorts[root%4];
    const tone=greenLeaves[2+Math.floor(vergeShoots()*4)];
    for(let i=0;i<nodes;i++) {
      if(x>site.width-.025||x<.04||onStair(x,depth,.018)||Math.hypot(x-stairPotX,depth-stairPotZ)<.16) break;
      const slopeX=(vergeSurface(x+.018,depth)-vergeSurface(x-.018,depth))/.036;
      const slopeZ=(vergeSurface(x,depth+.018)-vergeSurface(x,depth-.018))/.036;
      const y=vergeSurface(x,depth)+.012+.022*Math.sin(Math.PI*i/nodes);
      const bearing=direction+(i%2?1:-1)*(.73+.38*vergeShoots());
      const length=size*(.87+.33*vergeShoots())*(1-.37*i/nodes);
      ivyLeafBlade(stairRunners,{x,y,z:depth},bearing,length,length*.78,slopeX,slopeZ,(vergeShoots()-.5)*.49,.18,tone,.98,indices,Math.floor(stairAtlas()*7));
      x+=Math.cos(direction)*size*.62;
      depth+=Math.sin(direction)*size*.62;
    }
  }
  const landingSprigs=randomSequence(910835);
  const trailPlants=[[17.06,7.53,.21],[17.04,7.80,.26],[16.91,8.16,.31],[16.99,8.48,.20],
    [16.87,8.77,.25],[16.81,9.23,.19],[18.07,7.67,.17],[18.06,7.99,.22],[18.00,8.42,.24],[17.87,9.03,.22]];
  for(const [centerX,centerZ,radius] of trailPlants) {
    for(let shoot=0;shoot<19;shoot++) {
      const direction=landingSprigs()*Math.PI*2,spread=radius*Math.sqrt(landingSprigs());
      const x=centerX+Math.cos(direction)*spread,z=centerZ+Math.sin(direction)*spread;
      if(x>site.width-.048||onStair(x,z,.035)) continue;
      const base=vergeSurface(x,z)-.003, h=radius*(.37+.71*landingSprigs());
      const bearing=direction+(landingSprigs()-.5)*.81,dx=Math.cos(bearing),dz=Math.sin(bearing);
      const indices=stairRunners.cohorts[shoot%4], tone=greenLeaves[2+Math.floor(landingSprigs()*4)];
      let previous=-1;
      for(let node=0;node<5;node++) {
        const t=node/4,px=x+dx*h*t*(.24+.38*t),pz=z+dz*h*t*(.24+.38*t),y=base+h*t;
        const stem=ivyVertex(stairRunners,px-dz*.0014,y,pz+dx*.0014,stemColor,.99);
        ivyVertex(stairRunners,px+dz*.0014,y,pz-dx*.0014,stemColor,.86);
        if(previous>=0) indices.push(previous,previous+1,stem,stem,previous+1,stem+1);
        previous=stem;
        if(node===0) continue;
        const leafDirection=bearing+(node%2?1:-1)*1.12,length=(.037+.034*landingSprigs())*(1-.28*t);
        ivyLeafBlade(stairRunners,{x:px,y,z:pz},leafDirection,length,length*.66,dx*.32,dz*.32,.24,.31,tone,1.28,indices,Math.floor(stairAtlas()*7));
      }
    }
  }
  const slopeTufts={positions:[],colors:[],indices:[]};
  const tuftSeed=randomSequence(204131), tuftColor=new T.Color();
  const tuftPalette=['#535533','#6c7343','#7c8247','#8d9151','#9d9a64','#a59a74'];
  for(let patch=0;patch<1380;patch++) {
    if ((patch & 63) === 0) await yieldBuild();
    const z=4.34+tuftSeed()*5.28, landing=T.MathUtils.smoothstep(z,7.23,7.82);
    const center=17.58-.24*T.MathUtils.smoothstep(z,8.20,10.06)+.068*Math.sin(z*4.85);
    const side=tuftSeed()<.14?1:-1;
    const edge=T.MathUtils.lerp(side>0?site.stair.right:site.stair.left,center+side*.36,landing);
    const reach=side>0?.23:T.MathUtils.lerp(4.75,.95,landing);
    const x=edge+side*(.033+reach*tuftSeed()**1.25);
    if(x>site.width-.048 || inLawnBed(x,z,.12) || Math.hypot(x-stairPotX,z-stairPotZ)<.21) continue;
    if(x<site.stair.left-.15 && z>stoneFront(x)-.10 && z<wallEdge(x)+.23) continue;
    const cover=.55+.23*Math.sin(x*3.23+z*2.83)+.19*Math.sin(x*4.97-z*3.61);
    if(tuftSeed()>cover) continue;
    const lean=tuftSeed()*Math.PI*2;
    const height=(.055+.132*tuftSeed()**1.23)*(1+.41*landing);
    const count=5+Math.floor(tuftSeed()*6);
    for(let i=0;i<count;i++) {
      const angle=lean+(i-count*.5)*.49+(tuftSeed()-.5)*.56, dx=Math.cos(angle),dz=Math.sin(angle);
      const px=x+(tuftSeed()-.5)*.042,pz=z+(tuftSeed()-.5)*.043;
      const y=vergeSurface(px,pz)-.002, h=height*(.45+.69*tuftSeed());
      const width=.0016+.0028*tuftSeed(), reach=h*(.23+.72*tuftSeed());
      const first=slopeTufts.positions.length/3, midX=px+dx*reach*.33,midZ=pz+dz*reach*.33;
      slopeTufts.positions.push(px-dz*width,y,pz+dx*width,px+dz*width,y,pz-dx*width,
        midX-dz*width*.63,y+h*.63,midZ+dx*width*.63,midX+dz*width*.63,y+h*.63,midZ-dx*width*.63,
        px+dx*reach,y+h*(.62+.38*tuftSeed()),pz+dz*reach);
      tuftColor.set(tuftPalette[Math.floor(tuftSeed()*tuftPalette.length)]);
      for(const shade of [.52,.61,.90,.97,1.10]) slopeTufts.colors.push(tuftColor.r*shade,tuftColor.g*shade,tuftColor.b*shade);
      slopeTufts.indices.push(first,first+1,first+2,first+1,first+3,first+2,first+2,first+3,first+4);
    }
  }
  const vergeBlades=material('#ffffff',{side:T.DoubleSide,roughness:.99,vertexColors:true});
  plantMesh(slopeTufts,vergeBlades);
  const slopeRunners=runnerBed();
  const bankShoots=randomSequence(4878071);
  const bankAtlas=randomSequence(4925878);
  const understoryTints=['#3d5133','#566840','#667949','#74885a','#899565','#9ca581'].map(value=>new T.Color(value));
  for(let root=0;root<1050;root++) {
    if ((root & 63) === 0) await yieldBuild();
    const x=11.50+5.63*bankShoots(), z=4.77+2.86*bankShoots();
    if(onStair(x,z,.13)||inLawnBed(x,z,.18)||z>stoneFront(x)-.10
      ||Math.hypot(x-stairPotX,z-stairPotZ)<.21||vergeSurface(x,z)<.56) continue;
    const cover=.50+.24*Math.sin(x*3.23+z*2.83)+.19*Math.sin(x*4.97-z*3.61);
    const family=Math.min(5,Math.floor(4.5*bankShoots()+cover*1.4));
    if(bankShoots()>cover*.94) continue;
    const size=.024+bankShoots()**1.25*.051;
    const direction=bankShoots()*Math.PI*2;
    const reach=.067+bankShoots()*size*2.8;
    const lift=.022+.061*bankShoots()*(.61+.56*cover);
    const nodes=5+Math.floor(bankShoots()*4);
    const indices=slopeRunners.cohorts[root%4];
    const tone=understoryTints[family];
    let last=-1;
    for(let i=0;i<nodes;i++) {
      const t=i/(nodes-1), bearing=direction+(.28+cover*.54)*t;
      const vx=Math.cos(bearing), vz=Math.sin(bearing);
      const px=x+vx*reach*t,pz=z+vz*reach*t;
      if(onStair(px,pz,.080)||inLawnBed(px,pz,.10)||pz>stoneFront(px)-.083) break;
      const y=vergeSurface(px,pz)-.002+lift*Math.sin(Math.PI*t*.83);
      const width=.0017*(1-.63*t);
      const stem=ivyVertex(slopeRunners,px-vz*width,y,pz+vx*width,stemColor,.86);
      ivyVertex(slopeRunners,px+vz*width,y,pz-vx*width,stemColor,.73);
      if(last>=0) indices.push(last,last+1,stem,stem,last+1,stem+1);
      last=stem;
      if(i===0) continue;
      const dx=(vergeSurface(px+.026,pz)-vergeSurface(px-.026,pz))/.052;
      const dz=(vergeSurface(px,pz+.026)-vergeSurface(px,pz-.026))/.052;
      const turn=bearing+(i%2?1:-1)*(.76+.64*bankShoots());
      const bladeLength=size*(.81+.38*bankShoots())*(1-.22*t);
      const roll=(bankShoots()-.5)*.98,pitch=.12+.42*bankShoots();
      ivyLeafBlade(slopeRunners,{x:px,y:y+.002,z:pz},turn,bladeLength,bladeLength*(.72+.21*cover),dx*.64,dz*.64,
        roll,pitch,tone,.80+.29*bankShoots(),indices,Math.floor(bankAtlas()*7));
    }
  }
  const crestPlants=randomSequence(4991326);
  for(let patch=0;patch<112;patch++) {
    if ((patch & 15) === 0) await yieldBuild();
    const center=10.62+(patch+crestPlants())/112*6.37;
    const seam=stoneFront(center);
    const firstSide=patch%3===0;
    const back=firstSide ? seam+.105+crestPlants()*.13 : seam-.16-crestPlants()*.84;
    const span=.062+.23*crestPlants(), reach=.055+.19*crestPlants();
    const family=Math.floor(crestPlants()*understoryTints.length);
    const tones=understoryTints[family], count=9+Math.floor(crestPlants()*8);
    if(inLawnBed(center,back,.18)) continue;
    for(let i=0;i<count;i++) {
      const angle=crestPlants()*Math.PI*2,d=Math.sqrt(crestPlants());
      const x=center+Math.cos(angle)*span*d, z=back+Math.sin(angle)*reach*d;
      const stone=stoneFront(x);
      if(inLawnBed(x,z,.11)||onStair(x,z,.11)||Math.abs(z-stone)<.08
        ||Math.abs(z-wallEdge(x)-.34)<.20||Math.hypot(x-stairPotX,z-stairPotZ)<.21) continue;
      const ground=vergeSurface(x,z);
      if(ground<.60) continue;
      const y=ground+.017+(1-d)*(.033+.031*crestPlants());
      const length=(.038+.049*crestPlants()**1.18)*(.72+.28*d);
      const dx=(vergeSurface(x+.027,z)-vergeSurface(x-.027,z))/.054;
      const dz=(vergeSurface(x,z+.027)-vergeSurface(x,z-.027))/.054;
      const bearing=angle+(crestPlants()-.53)*.92;
      const indices=slopeRunners.cohorts[(i+patch)%4];
      ivyLeafBlade(slopeRunners,{x,y,z},bearing,length,length*(.63+.29*crestPlants()),dx*.54,dz*.54,
        (crestPlants()-.5)*.81,.20+.34*crestPlants(),tones,.73+.44*crestPlants(),indices,Math.floor(bankAtlas()*7));
    }
  }
  const marginVines=randomSequence(487509);
  for(const [center,reach] of [[11.36,.28],[11.52,.23],[12.68,.22],[13.61,.27],[13.75,.29]]) {
    const back=lawnBed.z+lawnBed.depth*.5;
    const rootZ=back+.135+.035*marginVines();
    const drift=(marginVines()-.5)*.24;
    const base=vergeSurface(center,rootZ)-.003;
    const tipZ=back-reach*.45;
    const growth=marginVines()*Math.PI*2;
    const indices=slopeRunners.cohorts[Math.floor(marginVines()*4)];
    let last=-1;
    for(let i=0;i<9;i++) {
      const t=i/8,x=center+drift*t+.012*Math.sin(7*t+growth)*t;
      const z=T.MathUtils.lerp(rootZ,tipZ,t);
      const touch=planterSoil+.023+.018*Math.sin(growth+t*4);
      const y=Math.max(i===0?base:vergeSurface(x,z)+.001,T.MathUtils.lerp(base,touch,T.MathUtils.smoothstep(t,0,.57)));
      const width=.0017*(1-.45*t);
      const stem=ivyVertex(slopeRunners,x-width,y,z,stemColor,.89);
      ivyVertex(slopeRunners,x+width,y,z,stemColor,.78);
      if(last>=0) indices.push(last,last+1,stem,stem,last+1,stem+1);
      last=stem;
      if(i===0) continue;
      const length=(.038+.043*marginVines())*(1-.24*t);
      const bearing=-1.52+(i%2?1:-1)*(.71+.51*marginVines());
      ivyLeafBlade(slopeRunners,{x,y:y+.002,z},bearing,length,length*.73,0,.06,(marginVines()-.5)*.81,.20,
        greenLeaves[2+Math.floor(marginVines()*4)],.82+.31*marginVines(),indices,Math.floor(marginVines()*7));
    }
  }
  const runnerMaterial=material('#ffffff',{map:ivyMap,normalMap:ivyNormal,normalScale:new T.Vector2(.29,.29),alphaTest:.39,vertexColors:true,
    side:T.DoubleSide,roughness:.98,envMapIntensity:.12});
  runnerMaterial.onBeforeCompile=shader=>{
    Object.assign(shader.uniforms,{seasonalLitter,winterCover});
    shader.vertexShader='varying vec3 ivyPosition;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n ivyPosition=position;');
    shader.fragmentShader='varying vec3 ivyPosition; uniform float seasonalLitter,winterCover;\n'+shader.fragmentShader.replace(
      '#include <map_fragment>', `
      vec4 lamina=texture2D(map,vMapUv);
      float vein=dot(lamina.rgb,vec3(.21,.72,.07));
      diffuseColor.rgb*=(.64+1.76*vein)*mix(vec3(.86,1.04,.89),vec3(1.13,1.05,.93),smoothstep(.06,.32,vein));
      float leafOff=smoothstep(.35,.90,seasonalLitter)*(1.0-winterCover);
      float shoulder=smoothstep(.79,1.63,ivyPosition.y);
      float wax=smoothstep(.05,.29,vein);
      diffuseColor.rgb*=1.0+leafOff*(.46+.76*shoulder);
      diffuseColor.rgb+=leafOff*wax*vec3(.026,.029,.023)*(.32+.68*shoulder);
      float bankFace=1.0-smoothstep(11.48,12.56,ivyPosition.x);
      float fold=sin(ivyPosition.x*4.14+ivyPosition.z*2.28+sin(ivyPosition.x*1.47+ivyPosition.y*3.2));
      float layer=smoothstep(-.54,.72,fold+.29*sin(ivyPosition.x*10.4-ivyPosition.y*12.6));
      float worn=leafOff*bankFace;
      float senescent=smoothstep(.48,.90,wax)*(.57+.43*shoulder);
      float olderVines=1.0-smoothstep(9.83,10.47,ivyPosition.x);
      diffuseColor.rgb*=mix(vec3(1),vec3(.99,.88,.92),worn*senescent);
      float exposedShoulder=olderVines*(.38+.62*smoothstep(.53,1.28,ivyPosition.y));
      diffuseColor.rgb*=1.0+worn*(.10+.65*exposedShoulder)*(.50+.50*layer);
      diffuseColor.rgb+=worn*wax*mix(vec3(.010,.009,.010),vec3(.052,.058,.068),exposedShoulder)*(.48+.52*layer);
      diffuseColor.rgb*=mix(vec3(1),mix(vec3(.84,.89,.86),vec3(1.08,1.11,1.08),layer),bankFace*.61);
      vec2 shape=floor(vMapUv*3.0);
      float leafMaturity=fract(sin(dot(shape,vec2(4.37,7.23)))*9.69);
      vec3 leafTone=mix(vec3(.86,1.04,.91),vec3(1.16,1.11,.88),leafMaturity);
      diffuseColor.rgb*=mix(vec3(1),leafTone,bankFace*.46);
      float leafSurface=smoothstep(.03,.31,vein);
      vec3 bladeVariation=mix(vec3(.64,.66,.68),vec3(1.13,1.10,1.03),leafSurface);
      diffuseColor.rgb*=mix(vec3(1),bladeVariation,bankFace);
      diffuseColor.rgb*=1.0-bankFace*(.13+.27*leafOff)*(.36+.64*shoulder);
      diffuseColor.a*=lamina.a;`)
      .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        float summerWax=(1.0-.52*leafOff)*(1.0-.70*winterCover);
        roughnessFactor=mix(roughnessFactor,.64+.26*(1.0-wax),bankFace*summerWax);
      `)
      .replace('#include <lights_fragment_end>', `#include <lights_fragment_end>
        vec3 leafNormal=inverseTransformDirection(normal,viewMatrix);
        float skyFacing=smoothstep(-.14,.86,leafNormal.y);
        float translucence=bankFace*(1.0-.54*leafOff)*(1.0-.74*winterCover);
        vec3 scattered=vec3(.053,.081,.047)*(.29+.71*skyFacing);
        reflectedLight.indirectDiffuse+=diffuseColor.rgb*scattered*translucence*(.64+.36*wax);
        reflectedLight.indirectSpecular*=1.0+bankFace*skyFacing*summerWax*.23;
      `);
    receiveCanopyLight(shader);
  };
  canopyReceivers.add(runnerMaterial);
  const runnerMeshes=[];
  for (const bed of [terraceRunners, stairRunners, slopeRunners]) {
    await yieldBuild();
    const ends=[0];
    for(const cohort of bed.cohorts) {
      for(const index of cohort) bed.indices.push(index);
      ends.push(bed.indices.length);
    }
    const geometry=plantMesh(bed,runnerMaterial,scene,true);
    runnerMeshes.push({geometry,ends});
  }

  const ivyTrails=randomSequence(16257);
  for(const [center,spread,density] of [[2.24,1.08,14],[4.12,.62,15],[5.87,.69,12],[7.43,.74,12],
    [8.97,.78,15],[10.45,.64,13],[14.67,.66,11],[16.19,.67,10]]) {
    for(let i=0;i<density;i++) {
      const x=center+(ivyTrails()-.5)*spread*2;
      const toe=profileToe(x);
      const rootZ=toe+.33+ivyTrails()*.51;
      if(onStair(x,rootZ,.14)||inLawnBed(x,rootZ,.13)) continue;
      const endZ=toe-.09-ivyTrails()*.23;
      const turn=(ivyTrails()-.5)*.51;
      const width=.009+ivyTrails()*.016;
      const sample=t=>{
        const lx=x+turn*t+.023*Math.sin(6.6*t+i);
        const lz=rootZ+(endZ-rootZ)*t;
        const slack=.028+.059*Math.sin(Math.PI*t)*(.32+.68*(i%3)*.5);
        return [lx,groundHeight(lx,lz)+slack,lz];
      };
      let previous=sample(0);
      for(let j=1;j<=12;j++) {
        const f=j/12, point=sample(f);
        if(i%3===0 && j%2===0) rod(previous,point,.0014,twig,'herbs');
        if(j%2===0) previous=point;
        const side=j%2===0?1:-1;
        const lx=point[0]+side*(.015+.044*ivyTrails()),lz=point[2]+.012*ivyTrails();
        const ly=Math.max(point[1],groundHeight(lx,lz)+.016);
        const r=width*(.72+.65*ivyTrails())*(1-.47*f);
        foliage(lx,ly,lz,r,.008,r*.74,.50+ivyTrails()*.43,'ivy',leafGeo);
        if(j%4===0) foliage(lx+side*.029,ly+.01,lz+.018,r*.79,.008,r*.69,.51+ivyTrails()*.34,'ivy',leafGeo);
      }
    }
  }
  for(const [x,z,r,h] of [[13.21,4.90,.38,.32],[13.62,4.98,.49,.5],[14.12,5.04,.33,.31],
    [14.68,5.03,.41,.42],[15.25,4.99,.53,.49],[15.80,4.92,.47,.42],[13.78,4.35,.20,.27]]) {
    for(let i=0;i<13;i++) {
      const a=i*2.39996, f=scrubRandom(), spread=r*Math.sqrt(1-f*f)*.76;
      instance(thickets[1],thicket,x+Math.cos(a)*spread,.47+.025+f*h*.65,z+Math.sin(a)*spread,
        r*.59,.15,r*.53,(scrubRandom()-.5)*1.23,a,(scrubRandom()-.5)*.68,'#b4bba3','brambles');
    }
  }
  const bedYaw=.12;
  const upperBeds=[[14.38,8.79,2.95,1.08],[11.28,9.17,2.90,1.08]];
  const rowCover=material('#fbfcfa',{map:bedDetailMap,side:T.DoubleSide,roughness:.98,vertexColors:true,
    transparent:true,depthWrite:false,forceSinglePass:true,emissive:'#d2d7ce',emissiveIntensity:.17});
  rowCover.onBeforeCompile=shader=>{
    shader.fragmentShader=shader.fragmentShader.replace('#include <map_fragment>',`
      float fiber=texture2D(map,vMapUv).r;
      float weave=smoothstep(.05,.90,fiber);
      diffuseColor.rgb*=.61+.56*weave;
      diffuseColor.a*=.71+.28*weave;`)
      .replace('#include <normal_fragment_begin>',`#include <normal_fragment_begin>
        float grazing=1.0-abs(dot(normal,normalize(vViewPosition)));
        diffuseColor.a=min(.94,diffuseColor.a*(1.0+.28*grazing*grazing));`);
  };
  const cloches=new T.Group(), openBeds=new T.Group();
  scene.add(cloches,openBeds);
  const borderWood=wood.clone();
  borderWood.vertexColors=true;
  borderWood.roughness=.94;
  const border={positions:[],colors:[],uv:[],indices:[]};
  const soilFinish=soil.clone();
  soilFinish.vertexColors=true;
  soilFinish.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec2 bedGroundPoint;\n'+shader.vertexShader.replace(
      '#include <begin_vertex>','#include <begin_vertex>\n bedGroundPoint=position.xz;');
    shader.fragmentShader='varying vec2 bedGroundPoint;\n'+shader.fragmentShader.replace('#include <map_fragment>',`
      #include <map_fragment>
      vec2 p=bedGroundPoint;
      float leftBed=1.0-step(12.82,p.x);
      float centre=mix(14.38,11.28,leftBed);
      float middle=mix(8.79,9.17,leftBed)-(p.x-centre)*.12058;
      float edge=min(mix(1.285,1.26,leftBed)-abs(p.x-centre+.16),.48-abs(p.y-middle));
      float mottle=.48*sin(dot(p,vec2(12.7,7.9)))+.32*sin(dot(p,vec2(24.1,-19.3)))+.20*cos(dot(p,vec2(41.3,36.7)));
      float finger=.077+.105*mottle+.032*sin(dot(p,vec2(64.1,43.7)));
      float shoulder=1.0-smoothstep(-.032,.15,edge-finger);
      diffuseColor.rgb=mix(diffuseColor.rgb,diffuseColor.rgb*vec3(.69,.75,.70)+vec3(.049,.039,.018),shoulder);
      if(edge < -.028+.061*mottle) discard;`);
  };
  function borderBoard(x0,z0,x1,z1,soilHeight,phase) {
    const length=Math.hypot(x1-x0,z1-z0), cuts=Math.ceil(length/.092);
    const crossX=(z1-z0)/length, crossZ=(x0-x1)/length;
    const start=border.positions.length/3;
    for(let i=0;i<=cuts;i++) {
      const t=i/cuts, x=x0+(x1-x0)*t, z=z0+(z1-z0)*t;
      const wear=.45+.27*Math.sin(13*t+phase)+.15*Math.sin(29*t+phase*.6);
      const width=.022+.006*Math.sin(25*t+phase);
      const base=vergeSurface(x,z)-.014;
      const top=Math.max(base+.006,soilHeight(x,z)+.003+.026*Math.cos(8*t+phase)+.011*Math.sin(25*t+phase));
      for(const [side,y,light,v] of [[-1,base,.46,.13],[-1,top,.68,.26],[1,top-.004,.83,.62],[1,base,.46,.88]]) {
        border.positions.push(x+side*width*.5*crossX,y,z+side*width*.5*crossZ);
        border.uv.push(t*length*.93+phase*.32,v);
        border.colors.push(light*wear+.17,light*wear+.16,light*wear+.13);
      }
      if(i) {
        const a=start+i*4-4;
        for(let face=0;face<3;face++) {
          const j=a+face;
          border.indices.push(j,j+4,j+1,j+1,j+4,j+5);
        }
      }
    }
  }
  const hoopSkin=material('#a9aba3',{roughness:.80});
  const clipGreen=material('#65d94a',{roughness:.79});
  await yieldBuild();
  const strawberryLeaf=new T.BufferGeometry();
  {
    const points=[], colors=[], indices=[];
    for(let i=0;i<=20;i++) {
      const t=i/20, width=(.043+Math.sin(Math.PI*t)**.72*(.35+.24*t))*(i%2?.83:1);
      const mid=.14*Math.sin(Math.PI*t)-.19*t*t;
      for(const [x,y,light] of [[-width,mid-.08,.68],[0,mid,1],[width,mid-.06,.80]]) {
        points.push(x,y,t);
        colors.push(light*.92,light,light*.86);
      }
      if(i) {
        const k=i*3;
        indices.push(k-3,k,k-2,k-2,k,k+1,k-2,k+1,k-1,k-1,k+1,k+2);
      }
    }
    strawberryLeaf.setAttribute('position',new T.Float32BufferAttribute(points,3));
    strawberryLeaf.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    strawberryLeaf.setIndex(indices);
    strawberryLeaf.computeVertexNormals();
  }
  const berryLeaves=material('#ffffff',{side:T.DoubleSide,vertexColors:true,roughness:.79});
  const berryForm=new T.SphereGeometry(1,16,12);
  const berryVertices=berryForm.attributes.position;
  for(let i=0;i<berryVertices.count;i++) {
    const y=berryVertices.getY(i),radial=.81+.32*y;
    berryVertices.setXYZ(i,berryVertices.getX(i)*radial,y*.87-.07*y*y,berryVertices.getZ(i)*radial);
  }
  berryForm.computeVertexNormals();
  const seedCanvas=document.createElement('canvas');
  seedCanvas.width=128; seedCanvas.height=96;
  const seedPaint=seedCanvas.getContext('2d');
  seedPaint.fillStyle='#f64937'; seedPaint.fillRect(0,0,128,96);
  for(let row=0;row<6;row++) for(let col=0;col<12;col++) {
    const x=(col+.25+.5*(row%2))*128/12,y=(row+.5)*16;
    seedPaint.fillStyle='#b4221b'; seedPaint.beginPath(); seedPaint.ellipse(x,y,1.9,3,0,0,Math.PI*2); seedPaint.fill();
    seedPaint.fillStyle='#e2ab62'; seedPaint.fillRect(x-.65,y-1.6,1.3,2.7);
  }
  const berryMap=new T.CanvasTexture(seedCanvas);
  berryMap.colorSpace=T.SRGBColorSpace;
  const berrySkin=material('#ffffff',{map:berryMap,roughness:.52});
  function strawberryCrown(x,y,z,heading,vigor,index) {
    shadeContact(x,y+.002,z,.21*vigor,.18*vigor,'crops',heading);
    for(let stem=0;stem<4+index%4;stem++) {
      const angle=heading+stem*2.40, reach=(.043+.013*(stem%3))*vigor;
      const tip=[x+Math.sin(angle)*reach,y+(.044+.031*(stem%3))*vigor,z+Math.cos(angle)*reach];
      plantStem([x,y,z],tip,.002*vigor,'crops');
      for(const lobe of [-1,0,1]) {
        const length=(lobe===0?.080:.061)*vigor;
        plantInstance(strawberryLeaf,berryLeaves,tip,[length*.81,length,length],-.12+.08*(stem%3),
          angle+lobe*1.03,lobe*.24,['#54703c','#426539','#6c813d','#4d783f'][(stem+index)%4],'crops');
      }
    }
    for(let fruit=0;fruit<(index%5===1?3:index%3);fruit++) {
      const angle=heading+fruit*2.57+.48,r=(.088+.013*fruit)*vigor;
      const tip=[x+Math.sin(angle)*r,y+.048+.012*fruit,z+Math.cos(angle)*r];
      plantStem([x,y+.018,z],tip,.0017*vigor,'crops');
      const radius=(.016+.002*((index+fruit)%4))*vigor;
      plantInstance(berryForm,berrySkin,[tip[0],tip[1]-radius*.66,tip[2]],[radius,radius*1.16,radius],.12,angle,.17,
        (index+fruit)%4===0?'#ca5642':'#df3830','crops');
      for(let sepal=0;sepal<5;sepal++) {
        plantInstance(strawberryLeaf,berryLeaves,tip,[radius*.27,radius,radius*.76],.36,angle+sepal*1.257,0,'#426133','crops');
      }
    }
  }
  for(const [cx,cz,w,d] of upperBeds) {
    await yieldBuild();
    const level=groundHeight(cx,cz)+.07;
    const centerZ=x=>cz-(x-cx)*Math.tan(bedYaw);
    const bedLength=w-.38, bedX=cx-.16, bedDepth=d-.12;
    const soilHeight=(x,z)=>{
      const crown=1-Math.min(1,Math.abs(z-centerZ(x))/(bedDepth*.5));
      return vergeSurface(x,z)+.021+.042*crown+.009*Math.sin(10*x+7*z)+.007*Math.cos(21*z-3*x);
    };
    const soilBed=new T.PlaneGeometry(1,1,18,8), bedPoints=soilBed.attributes.position;
    const bedUV=soilBed.attributes.uv;
    const soilColors=[];
    for(let i=0;i<bedPoints.count;i++) {
      const x=bedX+bedPoints.getX(i)*bedLength, z=centerZ(x)-bedPoints.getY(i)*bedDepth;
      const variation=.031*Math.sin(x*14.1+z*11.2)+.052*Math.cos(x*7.2-z*6.8)+.085*Math.sin(x*2.7+z*5.6);
      const bright=1.05+variation+.16*Math.sin(x*5.7+z*2.9);
      bedPoints.setXYZ(i,x,soilHeight(x,z)+.006*Math.sin(x*15+z*6),z);
      bedUV.setXY(i,x*.93,z*.93);
      soilColors.push(bright,bright*.96,bright*.91);
    }
    soilBed.computeVertexNormals();
    soilBed.setAttribute('color',new T.Float32BufferAttribute(soilColors,3));
    const earth=new T.Mesh(soilBed,soilFinish);
    earth.receiveShadow=true;
    const perimeter=[
      ...Array.from({length:19},(_,i)=>i),
      ...Array.from({length:8},(_,i)=>(i+2)*19-1),
      ...Array.from({length:18},(_,i)=>169-i),
      ...Array.from({length:7},(_,i)=>(7-i)*19),
    ];
    const sides={positions:[],colors:[],uv:[],indices:[]};
    for(let i=0;i<perimeter.length;i++) {
      const k=perimeter[i], x=bedPoints.getX(k), z=bedPoints.getZ(k), top=bedPoints.getY(k);
      const dx=x-bedX,dz=z-centerZ(x);
      const spill=.022+.063*(.5+.5*Math.sin(i*1.7+cx))+.068*(.5+.5*Math.sin(i*.48))**3;
      const footX=x+Math.sign(dx)*spill*Math.abs(dx)/(bedLength*.5);
      const footZ=z+Math.sign(dz)*spill*Math.abs(dz)/(bedDepth*.5);
      const foot=Math.min(top-.009,vergeSurface(footX,footZ)-.014);
      sides.positions.push(x,top,z,footX,foot,footZ);
      sides.uv.push(i*.092,top*.93,i*.092,foot*.93);
      const shade=.96+.105*Math.sin(i*.68)+.102*Math.cos(i*.24+cx);
      sides.colors.push(shade,shade*.96,shade*.92,shade*.8,shade*.78,shade*.75);
      const a=i*2,b=((i+1)%perimeter.length)*2;
      sides.indices.push(a,b,a+1,b,b+1,a+1);
    }
    plantMesh(sides,soilFinish,openBeds);
    openBeds.add(earth);
    const x0=bedX-bedLength*.5,x1=bedX+bedLength*.5;
    const z0=centerZ(x0),z1=centerZ(x1),halfDepth=bedDepth*.5;
    borderBoard(x0,z0-halfDepth,x1,z1-halfDepth,soilHeight,cx);
    borderBoard(x1,z1-halfDepth,x1,z1+halfDepth,soilHeight,cx+2);
    borderBoard(x1,z1+halfDepth,x0,z0+halfDepth,soilHeight,cx+4);
    borderBoard(x0,z0+halfDepth,x0,z0-halfDepth,soilHeight,cx+6);
    const bedDrift=randomSequence(Math.round(cx*1039));
    const litterTones=['#877252','#93865e','#8b795e','#6e6c45','#ab9672'];
    for(let island=0;island<22;island++) {
      const px=bedX+(bedDrift()-.5)*(bedLength+.24);
      const lip=(island%2?-1:1)*halfDepth;
      const spread=.08+bedDrift()*.19;
      for(let j=0;j<7+island%5;j++) {
        const x=px+(bedDrift()-.5)*spread*2, z=centerZ(x)+lip+(bedDrift()-.5)*spread;
        const inset=Math.min(bedLength*.5-Math.abs(x-bedX),halfDepth-Math.abs(z-centerZ(x)));
        const y=T.MathUtils.lerp(vergeSurface(x,z),soilHeight(x,z),T.MathUtils.smoothstep(inset,-.055,0));
        const size=.018+.035*bedDrift(), yaw=bedDrift()*6.28;
        instance(botanicalForms[j%2],botanical,x,y+.007,z,size,.011,size*.73,.07,yaw,
          (bedDrift()-.5)*.51,litterTones[(j+island)%litterTones.length],'bedLitter');
        if(j%4===0) instance(lawnTuft,lawnShoot,x,y-.003,z,.011,.036+.052*bedDrift(),.016,
          .16,yaw,0,'#8b905d','bedMargins');
      }
    }
    for(let i=0;i<53;i++) {
      const row=i%3, column=Math.floor(i/3);
      const x=bedX+(column-3+(random()-.5)*.90+.18*Math.sin(row+column))*(bedLength-.40)/6;
      const z=centerZ(x)+(row-1+(random()-.5)*.74+.13*Math.cos(column*1.6))*(bedDepth-.34)/2;
      const heading=random()*Math.PI*2, vigor=.53+1.07*random()**1.25;
      const strawberries=cx===upperBeds[0][0];
      if(strawberries && i<21) strawberryCrown(x,soilHeight(x,z)+.006,z,heading,vigor,i);
      for(let j=0;j<3;j++) {
        const reach=(.043+random()*.049)*vigor, rise=(.028+random()*.072)*vigor, sway=random()-.5;
        if(i>=21 || strawberries) continue;
        const yaw=heading+j*2.39+sway*.59, base=[x,soilHeight(x,z)+.006,z];
        const node=[x+Math.sin(yaw)*reach,base[1]+rise,z+Math.cos(yaw)*reach];
        plantStem(base,node,.0017*vigor,'crops');
        for(const lobe of [-1,0,1]) {
          const angle=yaw+lobe*(.86+.25*sway);
          const size=(lobe===0?.049:.039)*vigor*(.91+j*.09);
          const center=[node[0]+Math.sin(angle)*size*.62,node[1]+.006,node[2]+Math.cos(angle)*size*.62];
          plantInstance(botanicalForms[1],botanical,center,[size*1.12,size,size],-.12-sway*.70,angle,
            lobe*.25+sway*.48,j===0?'#99b777':'#bfd08f','crops');
        }
      }
    }
    const widths=cx>13?[.48,.46,.49,.51,.45]:[.44,.50,.47,.45,.48];
    const heights=cx>13?[.34,.40,.43,.39,.45]:[.36,.41,.38,.42,.35];
    const supports=(cx>13?[-.47,-.28,-.158,.048,.314]:[-.45,-.27,-.015,.207,.406]).map(t=>w*t);
    const offsets=cx>13?[.018,-.015,-.053,-.118,-.072]:[-.07,.04,-.05,-.03,.03];
    function hoopPoint(i,angle) {
      const arch=Math.sin(angle), x=cx+supports[i]+.021*Math.cos(angle+i*.66);
      return [x,level+.09+heights[i]*arch,centerZ(x)+offsets[i]*arch+widths[i]*Math.cos(angle)];
    }
    for(let i=0;i<supports.length;i++) {
      let previous=hoopPoint(i,0);
      previous[1]-=.013;
      for(let k=1;k<=14;k++) {
        const point=hoopPoint(i,k*Math.PI/14);
        point[1]-=.013;
        rod(previous,point,.0035,hoopSkin,'hoops');
        previous=point;
      }
      const crown=hoopPoint(i,Math.PI*.50);
      for(const wing of [-1,1]) {
        instance(ellipsoid,clipGreen,crown[0]-wing*.011,crown[1]+.029,crown[2]+wing*.024,
          .012,.014,.017,wing*.27,-.3,0,white,'fleeceClips');
      }
      instance(ellipsoid,clipGreen,crown[0],crown[1]+.028,crown[2],
        .005,.005,.024,.1,-.38,0,white,'fleeceClips');
    }
    const panelPositions=[],panelColors=[],panelUV=[],panelIndices=[];
    const last=supports.length-1, spanCount=14, acrossCount=20;
    const intervals=[-w*.5-.13,...supports,w*.5+.17];
    for(const side of [-1,1]) {
      const phase=cx*.8+side*.81;
      for(let bay=0;bay<intervals.length-1;bay++) {
        const drape=bay===0||bay===last+1, left=Math.max(0,bay-1), right=Math.min(last,bay);
        const length=intervals[bay+1]-intervals[bay], first=panelPositions.length/3;
        const slack=.51+.49*Math.sin(bay*2.83+phase*.67);
        const looseEnd=bay===last+1 && cx>13;
        const nickCenter=.19+.59*(.5+.5*Math.sin(bay*5.31+phase*2.1));
        for(let a=0;a<=spanCount;a++) {
          const t=a/spanCount, interior=4*t*(1-t), angleBias=Math.sin(t*Math.PI);
          const drop=drape?(bay===0?1-t:t):0;
          const weight=T.MathUtils.smoothstep(t,0,1);
          const x=intervals[bay]+t*length, archHeight=T.MathUtils.lerp(heights[left],heights[right],weight);
          const half=T.MathUtils.lerp(widths[left],widths[right],weight);
          const offset=T.MathUtils.lerp(offsets[left],offsets[right],weight);
          for(let b=0;b<=acrossCount;b++) {
            const v=b/acrossCount;
            const leading=side===1, pleat=Math.sin(x*5.3+.5*Math.sin(x*8.4+phase));
            const lip=leading?.066+.035*pleat+.080*interior*slack:.009+.011*pleat;
            const hem=b===0?.72:1;
            const lowerHem=T.MathUtils.smoothstep(v,.73,1);
            const missingCorner=Math.max(0,1-Math.abs(t-nickCenter)/(.095+.054*slack));
            const nick=lowerHem*missingCorner*(.10+.19*slack)*(drape?1.18:.56);
            const saggingEnd=looseEnd?drop*(.51+.49*Math.sin(v*4.8+side*.5)):0;
            const theta=(v*(1+lip)-lip)*1.83-nick;
            const arch=Math.max(0,Math.cos(theta)), shoulder=Math.sin(Math.min(theta,Math.PI/2));
            const wave=3.0*v+phase+bay*1.35;
            const ray=t+(.12*Math.sin(wave)+.08*Math.sin(v*1.7+bay))*(.2+v);
            const furrow=Math.exp(-((ray-.05-.39*v)**2)/.0028)+.82*Math.exp(-((ray-.97+.44*v)**2)/.0040);
            const endFold=drape?drop*(1-v*.69)*Math.sin(17*v+2*Math.sin(5*v+phase)-drop*3+phase):0;
            const rim=T.MathUtils.smoothstep(v,.75,1);
            const wrinkle=.025*Math.sin(x*13+2.7*Math.sin(v*4+phase))+.011*Math.sin(x*29-v*8+phase);
            const frontFan=looseEnd?drop*Math.exp(-((v-.14-.30*drop)**2)/.024):0;
            const fall=looseEnd?Math.pow(drop,.88)*Math.pow(1-v,1.26):0;
            const endLift=(.038+.048*Math.sin(theta*4+side))*arch;
            const pinch=Math.exp(-((t-.86+.43*v+.08*Math.sin(v*4+phase))**2)/(.0019+.0036*v));
            const gather=interior*(.46+.54*slack)*pinch*Math.sin(Math.PI*v);
            const y=level+.09+(archHeight+.009)*arch*(1-drop)+endLift*drop+.057*endFold
              -(!drape?.077+.080*slack:.063)*interior*arch*(.78+.22*v)
              +.072*furrow*interior*arch+wrinkle*(.32+.68*rim)*(.20+.80*interior)+.004*side-.055*rim+.061*gather+.095*nick+.086*saggingEnd-.063*frontFan;
            const z=centerZ(cx+x)+offset*arch+side*(half*shoulder+rim*(.060+.048*Math.sin(x*9+phase))
              +interior*(.109*furrow-.036)*(1-arch*.65)+.027*Math.sin(x*12+v*5)*rim-.064*gather+.12*saggingEnd*Math.cos(v*6.8+phase)
              +drop*(.078*Math.sin(theta*3.1+phase)+.040*(1-v)*(bay===last+1?1:.27)))
              +(.260+.043*side)*fall+.056*frontFan;
            const endPleat=.10*endFold+drop*(1-v)*.036*Math.cos(v*17+side);
            const endReturn=bay===last+1?drop*(.20*arch+.085*(1-v)):0;
            const pinchedLip=endPleat-endReturn+.029*arch*Math.cos(theta*2+bay)*angleBias;
            const wx=cx+x+pinchedLip+.087*saggingEnd*Math.sin(v*8.3+phase)
              +.040*nick*Math.sin(t*21+side)+.028*rim*interior*Math.sin(x*16+phase);
            const pooled=T.MathUtils.smoothstep(drop,.64,1);
            const ground=groundHeight(wx,z)+.020+.028*Math.sin(v*19+phase);
            const clothY=T.MathUtils.lerp(y,Math.max(ground,level+.015)+.045*Math.sin(theta*5+phase)**2,pooled);
            panelPositions.push(wx,Math.max(clothY,ground-.004),z);
            const tone=.91-.24*interior*furrow-.15*drop+.21*endFold-.15*gather-.19*frontFan
              +.046*Math.sin(theta*3+x*4+phase)-.095*rim*(.45+.55*Math.sin(x*19+phase));
            const ply=.75+.14*furrow*interior+.20*rim+.04*arch*(1-interior)+.09*drop+.10*gather;
            panelColors.push(tone,tone,tone+.004,ply*hem);
            const panelU=drape?drop:bay%2?t:1-t;
            panelUV.push(((side>0?0:128)+2+124*panelU)/512,1-((drape?128:0)+2+124*v)/256);
          }
        }
        for(let a=0;a<spanCount;a++) for(let b=0;b<acrossCount;b++) {
          const n=first+a*(acrossCount+1)+b, m=n+acrossCount+1;
          if(side>0) panelIndices.push(n,n+1,m,n+1,m+1,m);
          else panelIndices.push(n,m,n+1,n+1,m,m+1);
        }
      }
    }
    const cloth=new T.BufferGeometry();
    cloth.setAttribute('position',new T.Float32BufferAttribute(panelPositions,3));
    cloth.setAttribute('uv',new T.Float32BufferAttribute(panelUV,2));
    cloth.setAttribute('color',new T.Float32BufferAttribute(panelColors,4));
    cloth.setIndex(panelIndices);
    cloth.computeVertexNormals();
    const cover=new T.Mesh(cloth,rowCover);
    cover.receiveShadow=true;
    cover.renderOrder=2;
    cloches.add(cover);
  }

  plantMesh(border,borderWood,openBeds);
  const pathRandom=randomSequence(3751);
  const slat=new T.BoxGeometry(1,1,1,3,1,6);
  const {uv:slatUV,position:slatPoints,normal:slatNormals}=slat.attributes;
  for(let i=0;i<slatUV.count;i++) {
    const x=slatPoints.getX(i),y=slatPoints.getY(i),z=slatPoints.getZ(i);
    const split=Math.sin(x*9.6+.5)*(Math.abs(z)*2)**9;
    slatPoints.setXYZ(i,x+.020*Math.sin(z*12.7),y+.034*Math.cos(z*8.9+x*3.4),z+.033*split);
    if(Math.abs(slatNormals.getY(i))>.5) {
      slatUV.setXY(i,.25+(z+.5)*.49,.258+(x+.5)*.072);
    } else {
      const along=Math.abs(slatNormals.getX(i))>.5 ? z : x;
      slatUV.setXY(i,.25+(along+.5)*.49,.258+(y+.5)*.028);
    }
  }
  slat.computeVertexNormals();
  const pathWood=material('#ae9c83',{map:deckMap,normalMap:deckNormal,normalScale:new T.Vector2(.29,.29),roughness:.96});
  const slats=[];
  const workX=15.00, workZ=7.86, workY=groundHeight(workX,workZ)+.049;
  const fenceZ=x=>wallEdge(x)+.10;
  for(let x=9.74;x<15.35;) {
    const width=.077+.038*pathRandom(), cx=x+width*.5, z=fenceZ(cx);
    const height=.30+.065*pathRandom(), shade=.57+.28*pathRandom();
    if(Math.hypot(cx-workX,z-workZ)>.32) {
      plantInstance(slat,pathWood,[cx,vergeSurface(cx,z)+height*.46,z],[width,.030,height],
        -Math.PI/2+.033*(pathRandom()-.5),.12,.045*(pathRandom()-.5),tint.setRGB(shade,shade*.92,shade*.78),'');
    }
    x+=width+.018+.013*pathRandom();
  }
  for(let x=9.74;x<15.35;x+=.32) {
    const end=Math.min(x+.32,15.35),cx=(x+end)*.5,z=fenceZ(cx)+.026;
    if(Math.hypot(cx-workX,z-workZ)<.43) continue;
    const dy=vergeSurface(end,fenceZ(end))-vergeSurface(x,fenceZ(x));
    instance(boxGeo,pathWood,cx,vergeSurface(cx,z)+.14,z,end-x+.012,.044,.032,0,.12,Math.atan2(dy,end-x),'#87765e');
  }
  // Three uneven salvaged boards support the bowl, with the wet end grain visible at the lip.
  for(const [offset,width,length,shift,shade] of [
    [-.213,.175,.60,-.016,'#e5cbaa'],[-.015,.207,.64,.009,'#fff0cc'],[.190,.180,.59,.024,'#d9bfa4'],
  ]) {
    instance(slat,pathWood,workX+offset,workY-.034,workZ+shift,width,.064,length,0,-.045,0,shade);
  }
  const nurseryPot=material('#414142',{roughness:.84,side:T.DoubleSide,envMapIntensity:.29});
  // Mould marks and dry soil on the rolled wall, measured in vessel-local metres.
  const vesselNoise=`
    float potNoise(vec2 p) {
      vec2 i=floor(p),f=fract(p); f=f*f*(3.-2.*f);
      vec4 v=fract(sin(dot(i,vec2(23.37,58.17))+vec4(0.,23.37,58.17,81.54))*1538.7);
      return mix(mix(v.x,v.y,f.x),mix(v.z,v.w,f.x),f.y);
    }`;
  function vesselSurface(finish,key,fragment) {
    finish.customProgramCacheKey=()=>key;
    finish.onBeforeCompile=shader=>{
      shader.vertexShader='varying vec3 potPoint;\n'+shader.vertexShader.replace(
        '#include <begin_vertex>', '#include <begin_vertex>\n potPoint=position;');
      shader.fragmentShader='varying vec3 potPoint;\n'+vesselNoise+'\n'+shader.fragmentShader.replace(
        '#include <color_fragment>','#include <color_fragment>\n'+fragment);
    };
  }
  vesselSurface(nurseryPot,'upper-vessel-wall',`
    float angle=atan(potPoint.z,potPoint.x);
    vec2 p=vec2(angle*.245,potPoint.y);
    float grime=potNoise(p*vec2(56.,15.))*.66+potNoise(p*230.)*.34;
    float rib=cos(p.y*760.)*smoothstep(.055,.078,p.y)*(1.-smoothstep(.141,.16,p.y));
    diffuseColor.rgb*=.79+.41*grime+.12*rib;
    diffuseColor.rgb+=vec3(.039,.032,.024)*smoothstep(.54,.87,grime)*(1.-smoothstep(.025,.16,p.y));
  `);
  const potR=.255;
  const profile=[[.165,0],[.172,.023],[.220,.063],[potR,.198],[potR+.003,.210],
    [potR-.010,.213],[potR-.014,.194],[.199,.071],[.163,.044]];
  function vesselBody(profile,flex) {
    const potVertices=[], potIndices=[];
    for(let i=0;i<48;i++) {
      const a=2*Math.PI*i/48, next=(i+1)%48;
      for(const [radius,y] of profile) {
        const wall=radius+flex*.0023*Math.cos(a*3+.4)*(y/.213);
        potVertices.push(wall*Math.cos(a),y+flex*.0018*Math.sin(a*4-.4)*(y/.213),wall*Math.sin(a));
      }
      for(let k=0;k<profile.length-1;k++) {
        const row=i*profile.length+k, other=next*profile.length+k;
        potIndices.push(row,row+1,other+1,row,other+1,other);
      }
    }
    const potBody=new T.BufferGeometry();
    potBody.setAttribute('position',new T.Float32BufferAttribute(potVertices,3));
    potBody.setIndex(potIndices);
    potBody.computeVertexNormals();
    return potBody;
  }
  const potBody=vesselBody(profile,0);
  const moldedProfile=[[.166,-.009],[.176,-.009],[.188,-.002],[.215,.030],[.216,.036],
    [.212,.039],[.207,.034],[.183,.010],[.174,.006],[.163,-.009],[.171,-.009],[.173,.012],[.173,.020],[.178,.026],[.177,.031],
    [.184,.045],[.189,.048],[.19,.052],[.188,.056],[.224,.106],[.245,.181],[.245,.188],
    [.254,.191],[.258,.198],[.258,.207],[.254,.212],[.244,.211],[.242,.204],[.242,.192],[.199,.071],[.163,.044]];
  const potMesh=new T.Mesh(vesselBody(moldedProfile,1),nurseryPot);
  potMesh.position.set(workX,workY,workZ);
  potMesh.castShadow=potMesh.receiveShadow=true;
  scene.add(potMesh);
  shadeContact(workX,workY-.008,workZ,.54,.52,'',-.045);
  // A small nursery pot lies on its side against the planting bowl.
  const tippedPot=vesselBody([[.002,0],...potProfile],.65);
  instance(tippedPot,rackFinish,workX-.185,workY+.060,workZ+.236,.72,.72,.72,-1.23,-.52,.42,
    '#63717a');
  shadeContact(workX-.185,workY-.008,workZ+.207,.23,.20,'',-.38);
  const bedDetails=material('#d4c9b8',{map:bedDetailMap,side:T.DoubleSide,roughness:.94});
  const bowlCompost=bedDetails.clone();
  vesselSurface(bowlCompost,'upper-vessel-compost',`
    vec2 p=potPoint.xz;
    float clump=.58*potNoise(p*32.)+.42*potNoise(p*89.);
    float grit=potNoise(p*258.);
    vec3 earth=mix(vec3(.026,.017,.011),vec3(.088,.063,.041),clump)*(.74+.54*grit);
    float flakes=smoothstep(.72,.86,grit)*smoothstep(.42,.65,clump);
    diffuseColor.rgb=mix(earth,vec3(.33,.31,.26),flakes*.67);
  `);
  const soilRandom=randomSequence(913751);
  await yieldBuild();
  const potSurface=new T.BufferGeometry(), soilTop=[], soilUV=[], soilIndex=[];
  const earthAt=(x,z)=>.165+.013*Math.sin(13*x+Math.cos(22*z))+.008*Math.cos(21*z-8*x);
  for(let k=0;k<=5;k++) for(let i=0;i<32;i++) {
    const theta=i*Math.PI/16, r=.237*(k||.003)/5, x=r*Math.cos(theta),z=r*Math.sin(theta);
    soilTop.push(x,earthAt(x,z)+.003*soilRandom(),z);
    soilUV.push((351.5+94*x/.237)/512,1-(96+94*z/.237)/256);
    if(k>0) {
      const p=(k-1)*32+i,q=(k-1)*32+(i+1)%32;
      soilIndex.push(p,q,q+32,p,q+32,p+32);
    }
  }
  potSurface.setAttribute('position',new T.Float32BufferAttribute(soilTop,3));
  potSurface.setAttribute('uv',new T.Float32BufferAttribute(soilUV,2));
  potSurface.setIndex(soilIndex);
  potSurface.computeVertexNormals();
  instance(potSurface,bowlCompost,workX,workY,workZ,1,1,1,0,0,0,'#aa9b8a');
  const chipForm=new T.SphereGeometry(1,5,3);
  const chipFinish=material('#ffffff',{roughness:.95,flatShading:true});
  const chipColors=['#75715d','#ded8bd','#5b4633','#937357','#a88c69','#b9ac8b','#504436'];
  for(let i=0;i<120;i++) {
    const a=soilRandom()*Math.PI*2, r=Math.sqrt(soilRandom())*.225;
    const x=Math.cos(a)*r,z=Math.sin(a)*r, y=workY+earthAt(x,z)+.004;
    const size=.0022+soilRandom()**1.7*.0067, shell=i%9===1;
    instance(chipForm,chipFinish,workX+x,y,workZ+z,size*(shell?2.45:1.26),size*(shell?.28:.65),
      size*(shell?1.65:1),soilRandom()*.62,a,soilRandom()*.61,shell?'#ebdcca':chipColors[i%7]);
  }
  // The larger irregular shell pieces collect in pockets among the dark fines.
  for(const [x,z,size,angle] of [[-.12,-.07,.021,.5],[-.103,-.063,.012,-.2],
    [.09,.11,.015,.9],[.11,.115,.011,-.1],[.045,-.145,.017,1.1]]) {
    instance(chipForm,chipFinish,workX+x,workY+earthAt(x,z)+.006,workZ+z,
      size,.004,size*.67,.20,angle,.18,'#d7cdb5');
  }
  for(const [x,z,r,shade] of [[-.105,.04,.074,'#849b5e'],[-.073,.022,.042,'#adac6c'],
    [-.09,.075,.038,'#8e9c5e'],[.11,-.04,.055,'#d99549'],[.028,.105,.047,'#aa8d64']]) {
    const y=workY+earthAt(x,z);
    instance(botanicalForms[1],botanical,workX+x,y+.018,workZ+z,r,.040,r,.25,soilRandom()*6.28,.19,shade);
  }
  for(let i=0;i<11;i++) {
    const a=soilRandom()*Math.PI*2,r=soilRandom()*.185, x=r*Math.cos(a), z=r*Math.sin(a), h=earthAt(x,z);
    const heading=soilRandom()*Math.PI*2,len=.023+soilRandom()*.057;
    rod([workX+x,workY+h+.003,workZ+z],
      [workX+x+len*Math.cos(heading),workY+h+.012+soilRandom()*.035,workZ+z+len*Math.sin(heading)],.0016,twig);
  }
  const ties=material('#242522',{roughness:.59});
  const coilX=16.23, coilZ=7.81, coilY=groundHeight(coilX,coilZ)+.025;
  const basin=potBody.clone(), basinPoints=basin.attributes.position, basinUV=[];
  for(let i=0;i<basinPoints.count;i++) {
    const x=basinPoints.getX(i), y=basinPoints.getY(i), z=basinPoints.getZ(i), a=Math.atan2(z,x);
    const uneven=1+.06*Math.sin(3*a+.9)+.049*Math.cos(5*a);
    basinPoints.setXYZ(i,x*uneven,y+.019*Math.cos(3*a+.7)+.018*Math.sin(5*a),z*uneven);
    basinUV.push(.32+x*1.25+.36*y,.48+z*1.25+.65*y);
  }
  basin.setAttribute('uv',new T.Float32BufferAttribute(basinUV,2));
  basin.computeVertexNormals();
  instance(basin,gravel,coilX,coilY,coilZ,1.17,.77,1.13,0,.2,0,'#938879','upperTools');
  instance(smoothRound,soil,coilX,coilY+.137,coilZ,.248,.021,.248,0,0,0,'#635d4b','upperTools');
  const cableRandom=randomSequence(4880), knots=[];
  for(let loop=0;loop<15;loop++) {
    const cx=(cableRandom()-.5)*.23, cz=(cableRandom()-.5)*.18, heading=cableRandom()*3.14;
    const width=.124+cableRandom()*.092, depth=.066+cableRandom()*.081;
    const high=loop>12?.092:.033, phase=cableRandom()*6.28;
    for(let k=0;k<8;k++) {
      const a=k*Math.PI/4+phase, u=width*Math.cos(a), v=depth*Math.sin(a);
      knots.push(new T.Vector3(cx+u*Math.cos(heading)-v*Math.sin(heading),
        .14+loop*.0028+high*(.56+.44*Math.sin(a+phase))+.011*Math.sin(a*2.1+loop),
        cz+u*Math.sin(heading)+v*Math.cos(heading)));
    }
  }
  for(const [x,y,z] of [[-.08,.21,-.10],[-.18,.32,-.17],[-.12,.39,-.23],[-.025,.32,-.25],
    [.09,.17,-.28],[.22,.13,-.19],[.24,.17,-.05],[.16,.19,.04]]) knots.push(new T.Vector3(x,y,z));
  const cord=new T.BufferGeometry(), cordPoints=[], cordFaces=[];
  const cablePoint=new T.Vector3(), tangent=new T.Vector3(), radial=new T.Vector3(), binormal=new T.Vector3();
  for(let i=1;i<knots.length-1;i++) {
    const a=knots[i-1].clone().lerp(knots[i],.5), b=knots[i], c=b.clone().lerp(knots[i+1],.5);
    for(let k=0;k<4;k++) {
      const t=k/4, u=1-t, start=cordPoints.length/3;
      cablePoint.copy(a).multiplyScalar(u*u).addScaledVector(b,2*u*t).addScaledVector(c,t*t);
      tangent.copy(b).sub(a).multiplyScalar(u).addScaledVector(c,t).addScaledVector(b,-t).normalize();
      radial.crossVectors(tangent,up).normalize();
      binormal.crossVectors(tangent,radial);
      for(let j=0;j<5;j++) {
        const angle=j*2*Math.PI/5, point=cablePoint.clone()
          .addScaledVector(radial,.0062*Math.cos(angle)).addScaledVector(binormal,.0062*Math.sin(angle));
        cordPoints.push(point.x,point.y,point.z);
        if(start) {
          const n=start+j, m=start+(j+1)%5;
          cordFaces.push(n-5,m-5,n,m-5,m,n);
        }
      }
    }
  }
  cord.setAttribute('position',new T.Float32BufferAttribute(cordPoints,3));
  cord.setIndex(cordFaces);
  cord.computeVertexNormals();
  instance(cord,ties,coilX,coilY,coilZ,1,1,1,0,0,0,white,'upperTools');
  const stakes=new T.BufferGeometry(), postVertices=[], postUV=[];
  function postVertex(x,y,z,u,v) {
    postVertices.push(x,y,z);
    postUV.push(u,1-v);
  }
  for(let k=0;k<=12;k++) {
    const a=k*Math.PI/12, b=(k+1)%13*Math.PI/12, ax=Math.cos(a), az=Math.sin(a), bx=Math.cos(b), bz=Math.sin(b);
    for(const [x,z,height,frac] of [[ax,az,0,0],[ax,az,1,0],[bx,bz,1,1],[ax,az,0,0],[bx,bz,1,1],[bx,bz,0,1]]) {
      postVertex(x,height,z,(450+(k+frac)/13*58)/512,(67+(1-height)*55)/256);
    }
    if(k<12) for(const [x,z] of [[0,0],[bx,bz],[ax,az]]) {
      postVertex(x,1,z,(451+(x+1)*28)/512,(4+z*55)/256);
    }
  }
  stakes.setAttribute('position',new T.Float32BufferAttribute(postVertices,3));
  stakes.setAttribute('uv',new T.Float32BufferAttribute(postUV,2));
  stakes.computeVertexNormals();
  let spiral=0;
  const edgingY=groundHeight(16.12,8.38);
  for(let i=0;i<29;i++) {
    const r=.019+.0059*spiral, x=16.12+Math.cos(spiral)*r, z=8.38+Math.sin(spiral)*r;
    const h=.255+cableRandom()*.018, width=.042+cableRandom()*.004, shade=.71+cableRandom()*.25;
    instance(stakes,bedDetails,x,edgingY,z,width,h,width,(cableRandom()-.5)*.065,Math.PI*.5-spiral,(cableRandom()-.5)*.04,
      tint.setRGB(shade,shade*.97,shade*.93),'upperTools');
    spiral+=.076/r;
  }
  for(let i=0;i<2200;i++) {
    const x=random()*site.width, z=2.98+random()*(site.depth-2.98);
    if(inLawnBed(x,z,.025)||onStair(x,z,.009)) continue;
    const group=z>5.85?'upperLitter':'fallenLeaves', r=.023+random()*.031;
    const slopeX=(groundHeight(x+.03,z)-groundHeight(x-.03,z))/.06;
    const slopeZ=(groundHeight(x,z+.03)-groundHeight(x,z-.03))/.06;
    instance(botanicalForms[i%2],botanical,x,groundHeight(x,z)+.010,z,r,.016,r*.87,
      -Math.atan(slopeZ),random()*6.28,Math.atan(slopeX),'#d2ba92',group);
  }
  const lawnLeaves=material('#ffffff',{
    map:pinnateMap,vertexColors:true,side:T.DoubleSide,roughness:.92,envMapIntensity:.35
  });
  lawnLeaves.onBeforeCompile=shader=>{
    shader.vertexShader='varying vec3 paperTone;\n'+shader.vertexShader.replace(
      '#include <color_vertex>','#include <color_vertex>\n paperTone=instanceColor;');
    shader.fragmentShader='varying vec3 paperTone;\n'+shader.fragmentShader.replace('#include <color_fragment>',`
      vec2 margin=vMapUv-vec2(.5,.52);
      float curl=.22*smoothstep(.20,.51,abs(margin.x)+.12*sin(vMapUv.y*16.));
      float rib=abs(fract(vMapUv.y*7.0+.81*abs(margin.x)+.14*sin(vMapUv.x*6.28))-.5);
      float veins=.13*(1.0-smoothstep(.015,.07+fwidth(rib),rib))*(1.0-abs(margin.x));
      float lamina=.55+.49*diffuseColor.g+.17*vColor.r-curl-veins;
      diffuseColor.rgb=paperTone*lamina+vec3(.014,.009,.005);`);
  };
  const paperTones=['#cfbca9','#e4d8c6','#a9775f','#ac7c4c','#d2a09d','#c3ac87','#d8ccba','#95745a','#b37e6e'];
  const rimPlants=randomSequence(4882297);
  for(const [start,end] of [[.28,5.79],[10.61,17.90]]) {
    for(let x=start;x<end;x+=.19+.45*rimPlants()) {
      const clumps=2+Math.floor(rimPlants()*5);
      for(let i=0;i<clumps;i++) {
        const px=T.MathUtils.clamp(x+(rimPlants()-.5)*.24,start,end);
        const z=3.024+.128*rimPlants()**1.87;
        const y=vergeSurface(px,z);
        const size=.0052+.0044*rimPlants();
        tint.set(i%4===0?'#84845e':'#647749').multiplyScalar(.67+.55*rimPlants());
        instance(lawnTuft,lawnShoot,px,y-.002,z,size,.026+.061*rimPlants(),size*1.13,
          (rimPlants()-.5)*.61,rimPlants()*Math.PI*2,(rimPlants()-.5)*.41,tint,'lawnRim');
      }
    }
  }
  for(let n=0;n<164;n++) {
    const x=n%3===0?.37+5.32*rimPlants():10.72+6.96*rimPlants();
    const z=3.068+.36*rimPlants()**1.85;
    const y=vergeSurface(x,z)+.010;
    const r=.013+.035*rimPlants()**1.23;
    tint.set(paperTones[Math.floor(rimPlants()*paperTones.length)]).multiplyScalar(.72+.42*rimPlants());
    instance(curls[n%2],lawnLeaves,x,y,z,r,.61*r,1.11*r,(rimPlants()-.5)*.35,rimPlants()*Math.PI*2,
      (rimPlants()-.5)*.55,tint,'rimLitter');
  }
  // Wind traps curled leaves between the board ends and the uphill side of the crop bed.
  const bowlDrift=randomSequence(487988);
  const driftColors=['#9d734d','#b99b76','#826043','#a98859','#a3936c','#785a46'];
  for(const [cx,cz,rx,rz] of [[15.28,7.99,.23,.15],[15.42,8.20,.31,.12],
    [15.15,8.24,.24,.14],[14.78,8.18,.32,.11],[14.53,7.95,.31,.15],[15.61,8.39,.14,.38]]) {
    for(let i=0;i<30;i++) {
      const angle=bowlDrift()*Math.PI*2,r=Math.sqrt(bowlDrift());
      const x=cx+Math.cos(angle)*rx*r,z=cz+Math.sin(angle)*rz*r;
      if(Math.abs(x-workX)<.28 && Math.abs(z-workZ)<.30) continue;
      const size=.014+.023*bowlDrift();
      instance(curls[i%3],lawnLeaves,x,vergeSurface(x,z)+.006,z,size,size*.53,size*1.28,
        (bowlDrift()-.5)*.37,bowlDrift()*6.28,(bowlDrift()-.5)*.39,driftColors[i%6],'bowlLitter');
    }
  }
  const forestScatter=randomSequence(895134);
  const forestLeafColors=['#997858','#846a53','#a78e66','#795c4c','#91806b','#b09570','#796b50'];
  for(let drift=0;drift<175;drift++) {
    const cx=14.05+forestScatter()*6.10, cz=10.10+forestScatter()*9.20;
    const spread=.11+.57*forestScatter();
    for(let i=0;i<14;i++) {
      const angle=forestScatter()*Math.PI*2, radius=spread*Math.sqrt(forestScatter());
      const x=cx+Math.cos(angle)*radius, z=cz+Math.sin(angle)*radius*.56;
      if(z<9.96 || (z<site.depth && x>=site.width)) continue;
      const floor=z<site.depth?vergeSurface(x,z):woodlandJoin(x,z);
      const size=.017+.037*forestScatter()**1.25;
      instance(curls[i%3],lawnLeaves,x,floor+.008+.009*forestScatter(),z,size,size*.59,size*1.31,
        .12*(forestScatter()-.5),forestScatter()*6.28,.26*(forestScatter()-.5),
        forestLeafColors[Math.floor(forestScatter()*forestLeafColors.length)],'forestDuff');
    }
  }
  const autumnLawn=randomSequence(217853);
  for(let i=0;i<2980;i++) {
    const x=5.47+autumnLawn()*10.91, toe=profileToe(x), z=3.09+autumnLawn()*(toe-3.13);
    if(inLawnBed(x,z,.056)||onStair(x,z,.025)) continue;
    const gathering=.46+.17*Math.cos(x*3.2-z*2.62)+.15*Math.sin(x*6.7+z*6.1)+.14*T.MathUtils.smoothstep(z,toe-.49,toe);
    if(autumnLawn()>gathering) continue;
    const r=.013+Math.pow(autumnLawn(),1.24)*.031;
    const dy=(groundHeight(x,z+.042)-groundHeight(x,z-.042))/.084;
    const dx=(groundHeight(x+.042,z)-groundHeight(x-.042,z))/.084;
    const lift=.009+autumnLawn()*.017, heading=autumnLawn()*6.28;
    const age=.76+.40*autumnLawn();
    instance(curls[i%curls.length],lawnLeaves,x,groundHeight(x,z)+lift,z,
      r,r*(.82+age*.49),r*1.16,-Math.atan(dy)+.26*Math.sin(i),heading,Math.atan(dx)+.37*Math.cos(i*1.4),
      tint.set(paperTones[i%paperTones.length]).multiplyScalar(age),'lawnLitter');
  }
  const lawnDrift=randomSequence(48762713);
  for(let patch=0;patch<79;patch++) {
    const center=4.25+(patch+lawnDrift())/79*7.42;
    const toe=drapeToe(center);
    const depth=3.12+lawnDrift()*(toe-3.20);
    const reach=.17+.38*lawnDrift();
    for(let i=0;i<9;i++) {
      const angle=lawnDrift()*Math.PI*2, r=reach*Math.sqrt(lawnDrift());
      const x=center+Math.cos(angle)*r,z=depth+Math.sin(angle)*r*.69;
      if(z<3.12||z>drapeToe(x)-.085||inLawnBed(x,z,.07)) continue;
      const length=.013+.035*lawnDrift()**1.67;
      const hue=paperTones[Math.floor(lawnDrift()*paperTones.length)];
      const tone=tint.set(hue).multiplyScalar(.69+.42*lawnDrift());
      const h=vergeSurface(x,z)+.006+.004*lawnDrift();
      instance(curls[i%3],lawnLeaves,x,h,z,length,length*.59,length*1.17,
        (lawnDrift()-.5)*.49,lawnDrift()*Math.PI*2,(lawnDrift()-.5)*.50,tone,'lawnLitter');
    }
  }
  for(let drift=0;drift<115;drift++) {
    const center=.28+autumnLawn()*12.15;
    const onFace=autumnLawn()<.65;
    const depth=onFace ? (drift%3===0 ? ivyCrown(center)*(.67+.34*autumnLawn()) : .24+.69*autumnLawn()) : .015;
    const span=.08+autumnLawn()*.20;
    for(let i=0;i<8;i++){
      const x=center+(autumnLawn()-.5)*span*2, t=Math.max(0,depth+(autumnLawn()-.5)*.11);
      const z=onFace ? drapeToe(x)+t+ivyFootShift(x,t,ivyLobe(x,t))
        : profileToe(x)+t*1.35-.05+(autumnLawn()-.5)*.18;
      if(inLawnBed(x,z,.06))continue;
      const y=onFace ? vergeSurface(x,z)+.021+ivyDrape(x,t)*(1.12+.18*Math.sin(i+drift))
        : groundHeight(x,z)+.014;
      const r=(.013+autumnLawn()*.024)*(onFace?1.44:1.26), yaw=autumnLawn()*6.28;
      const tilt=onFace?-Math.atan((vergeSurface(x,z+.04)-vergeSurface(x,z-.04))/.08)+(autumnLawn()-.5)*.47:(autumnLawn()-.5)*.46;
      instance(curls[i],lawnLeaves,x,y,z,r,r*.49,r*1.10,tilt,yaw,(autumnLawn()-.5)*.76,
        tint.set(paperTones[(drift+i)%paperTones.length]).multiplyScalar((.69+.40*autumnLawn())*(onFace?1.24:1)),'lawnLitter');
    }
  }
  const trappedLeaves=randomSequence(581347);
  for(let patch=0;patch<162;patch++) {
    const inLawn=patch>=106;
    const center=.37+((inLawn?patch-106:patch)+trappedLeaves())*11.34/(inLawn?56:106);
    const atToe=patch%3!==0;
    const span=.047+(inLawn?.44:.24)*trappedLeaves();
    const depth=inLawn ? -.33-1.05*trappedLeaves() : atToe ? ivyHem(center)-.09-.12*trappedLeaves() : ivyCrown(center)+.15+.68*trappedLeaves();
    for(let i=0;i<(inLawn?13:8);i++) {
      const angle=trappedLeaves()*Math.PI*2, reach=Math.sqrt(trappedLeaves());
      const x=center+Math.cos(angle)*span*reach, d=depth+Math.sin(angle)*(.070+.17*span)*reach;
      const z=drapeToe(x)+d+ivyFootShift(x,d,ivyLobe(x,d));
      if(inLawnBed(x,z,.08)) continue;
      const y=vergeSurface(x,z)+.011+.010*trappedLeaves()+ivyDrape(x,d)*.72;
      const pitch=-Math.atan((vergeSurface(x,z+.03)-vergeSurface(x,z-.03))/.06);
      const size=.013+(inLawn?.047:.032)*trappedLeaves()**1.21;
      const shade=paperTones[Math.floor(trappedLeaves()*paperTones.length)];
      tint.set(shade).multiplyScalar(.78+.36*trappedLeaves());
      instance(curls[i%2],lawnLeaves,x,y,z,size,size*.59,size*1.11,
        pitch+(trappedLeaves()-.5)*.39,trappedLeaves()*Math.PI*2,(trappedLeaves()-.5)*.45,tint,'trappedLeaves');
    }
  }
  const bankLitter=randomSequence(4878074);
  for(let i=0;i<1370;i++) {
    const x=12.48+4.62*bankLitter(), z=4.46+3.16*bankLitter();
    if(onStair(x,z,.12)||inLawnBed(x,z,.085)||z>stoneFront(x)-.090
      ||Math.hypot(x-stairPotX,z-stairPotZ)<.17) continue;
    const seam=.53+.24*Math.sin(x*3.2+z*2.8)+.19*Math.cos(x*7.9-z*5.7);
    if(bankLitter()>seam) continue;
    const dx=(vergeSurface(x+.020,z)-vergeSurface(x-.020,z))/.04;
    const dz=(vergeSurface(x,z+.020)-vergeSurface(x,z-.020))/.04;
    const size=.016+.036*bankLitter()**1.4, lift=.006+.007*bankLitter();
    const hue=paperTones[Math.floor(bankLitter()*paperTones.length)];
    tint.set(hue).multiplyScalar(.78+.36*bankLitter());
    instance(curls[i%3],lawnLeaves,x,vergeSurface(x,z)+lift,z,
      size,size*.55,size*(1.03+.29*bankLitter()),-Math.atan(dz),bankLitter()*6.28,Math.atan(dx),
      tint,'bankLeafLitter');
  }
  const vergeRandom=randomSequence(94311);
  const oldLeaf=['#926c48','#ae8d65','#9e744f','#847358','#c9a670','#694d36','#956a39','#b79d83'];
  const liveLeaf=['#56682e','#6d883a','#849738','#a1a840','#465d30','#63793b'];
  const driftRandom=randomSequence(487805);
  const stair=site.stair, stairWidth=stair.right-stair.left;
  const stairTop=stair.start+stair.tread*stair.count;
  const duffPocketPositions=[], duffPocketUV=[], duffPocketColors=[], duffPocketIndices=[];
  const duffRandom=randomSequence(487891);
  const stairPockets=[
    [0,-1,.21,.17,.031],[0,1,.14,.08,.019],[1,1,.24,.14,.027],
    [2,-1,.16,.12,.028],[3,1,.12,.14,.019],[4,-1,.25,.16,.026],
    [5,1,.16,.13,.021],[6,-1,.09,.08,.016],[7,1,.21,.17,.022],
    [9,1,.18,.11,.020],[10,-1,.17,.10,.018]
  ];
  for(const [step,side,reach,depth,thickness] of stairPockets) {
    const edge=side>0?stair.right:stair.left;
    const back=stair.start+(step+1)*stair.tread, y=.395+(step+1)*.145;
    const first=duffPocketPositions.length/3, slices=8;
    for(let k=0;k<=slices;k++) {
      const along=k/slices, finger=duffRandom();
      const x=edge-side*(-.045+along*(reach+.045));
      const spread=depth*(1-along*.88)*(.60+.63*finger);
      for(let j=0;j<4;j++) {
        const toRiser=j/3, z=back-spread*(1-toRiser)+.002;
        const onBank=side*(x-edge)>0;
        const bed=onBank?T.MathUtils.lerp(y,vergeSurface(x,z),Math.min(1,Math.abs(x-edge)/.039)):y;
        const crest=thickness*(1-along**1.65)*toRiser*(.50+.60*finger);
        const py=bed+crest+(j===0||k===slices?-.005:.001);
        duffPocketPositions.push(x,py,z);
        duffPocketUV.push(x*3.1+step*.32,z*3.1+side*.21);
        const tone=.74+.31*duffRandom()+.09*toRiser;
        const cover=Math.min(1,(slices-k)*.70,j*.78);
        duffPocketColors.push(tone,tone*.98,tone*.91,cover);
        if(k>0 && k<slices && j===2 && finger>.24) {
          const size=.024+.024*duffRandom();
          const hue=['#988372','#ad8760','#b9a268','#76634e','#a58579'][Math.floor(duffRandom()*5)];
          instance(curls[k%4],lawnLeaves,x,py+.003,z,size,size*.69,size*1.24,
            -.13-.20*finger,duffRandom()*Math.PI*2,(duffRandom()-.5)*.49,hue,'treadDrifts');
        }
        if(k>0 && j>0) {
          const n=first+4*k+j;
          if(side<0) duffPocketIndices.push(n-5,n-4,n,n-5,n,n-1);
          else duffPocketIndices.push(n-5,n,n-4,n-5,n-1,n);
        }
      }
    }
  }
  const seamRandom=randomSequence(487836);
  const vergePockets=[
    [17.075,4.35,.072,.16],[18.065,4.70,.052,.25],[17.02,4.98,.11,.21],
    [17.065,5.48,.069,.17],[18.076,5.72,.064,.24],[17.01,6.17,.105,.23],
    [18.064,6.52,.052,.19],[17.045,6.89,.083,.30],[18.082,7.23,.063,.21],
    [17.03,7.33,.092,.13],[18.045,7.88,.085,.17],[17.08,8.07,.13,.20],
    [17.95,8.40,.11,.23],[16.99,8.60,.14,.23]
  ];
  for(const [cx,cz,rx,rz] of vergePockets) {
    const first=duffPocketPositions.length/3, rotation=seamRandom()*.5;
    const addSoil=(x,z,lift,cover)=>{
      duffPocketPositions.push(x,vergeSurface(x,z)+lift,z);
      duffPocketUV.push(x*3.1,z*3.1);
      duffPocketColors.push(.72,.64,.53,cover);
    };
    addSoil(cx,cz,.018,.96);
    for(let i=0;i<9;i++) {
      const angle=rotation+i*Math.PI*2/9, radius=.74+.25*seamRandom();
      addSoil(cx+rx*radius*Math.cos(angle),cz+rz*radius*Math.sin(angle),.003,.12);
      duffPocketIndices.push(first,first+1+(i+1)%9,first+1+i);
    }
    const sign=seamRandom()<.5?-1:1;
    const rootPoint=(u,v,lift)=>{
      const x=cx+u*rx,z=cz+sign*v*rz;
      return [x,vergeSurface(x,z)+lift,z];
    };
    const joint=rootPoint(.13,-.09,.025);
    rod(rootPoint(-.35,-.86,.008),joint,.005,twig,'landingEdge');
    rod(joint,rootPoint(-.29,.87,.008),.0038,twig,'landingEdge');
    rod(joint,rootPoint(.56,.36,.009),.0025,twig,'landingEdge');
    const bearing=seamRandom()*6.28, count=3+Math.floor(seamRandom()*5);
    for(let i=0;i<count;i++) {
      const yaw=bearing+i*2.40+seamRandom()*.55;
      const size=.022+.021*seamRandom();
      const [x,y,z]=rootPoint(.32*Math.cos(yaw),.34+.23*Math.sin(yaw),.024);
      instance(curls[i%4],lawnLeaves,x,y,z,size*.71,size*.81,size*1.14,
        -.19+seamRandom()*.55,yaw,(seamRandom()-.5)*.49,liveLeaf[i%liveLeaf.length],'stairGroundcover');
    }
  }
  const driftPalette=['#766443','#977a55','#a48a65','#65563f','#988776'];
  const edgingWind=randomSequence(4880217);
  for(let cx=9.83;cx<14.87;cx+=.25+.46*edgingWind()) {
    const span=.17+.27*edgingWind(), depth=.10+.13*edgingWind(), crest=.050+.09*edgingWind();
    const first=duffPocketPositions.length/3, ribs=11;
    const floor=(x,z,u,v)=>vergeSurface(x,z)+crest*(1-u*u)*(1-v)**1.65;
    for(let i=0;i<=ribs;i++) {
      const u=2*i/ribs-1, x=cx+span*u, toe=.80+.30*edgingWind();
      for(let j=0;j<=4;j++) {
        const v=j/4,z=fenceZ(x)+.009+depth*(1-u*u)*toe*v;
        duffPocketPositions.push(x,floor(x,z,u,v)-.003,z);
        duffPocketUV.push(x*3.1,z*3.1);
        duffPocketColors.push(.69,.61,.49,(1-u*u)*(1-v*v));
        if(i && j) {
          const n=first+i*5+j;
          duffPocketIndices.push(n-6,n-5,n,n-6,n,n-1);
        }
      }
    }
    for(let i=0;i<30;i++) {
      const u=edgingWind()*2-1, x=cx+span*u, v=edgingWind();
      const z=fenceZ(x)+.015+depth*(1-u*u)*v;
      const level=floor(x,z,u,v)+.002;
      const size=.017+.022*edgingWind(), hue=driftPalette[Math.floor(edgingWind()*driftPalette.length)];
      instance(curls[i%4],lawnLeaves,x,level,z,size,.42*size,size*1.25,
        .15+.26*(1-v),edgingWind()*6.28,(edgingWind()-.50)*.71,hue,'treadDrifts');
    }
  }
  await yieldBuild();
  const bankContact=new T.BufferGeometry();
  bankContact.setAttribute('position',new T.Float32BufferAttribute(duffPocketPositions,3));
  bankContact.setAttribute('uv',new T.Float32BufferAttribute(duffPocketUV,2));
  bankContact.setAttribute('color',new T.Float32BufferAttribute(duffPocketColors,4));
  bankContact.setIndex(duffPocketIndices);
  bankContact.computeVertexNormals();
  const pockets=new T.Mesh(bankContact,material('#f4eee0',{map:leafMouldMap,vertexColors:true,transparent:true,depthWrite:false,roughness:1}));
  pockets.receiveShadow=true;
  scene.add(pockets);
  const stairVines=randomSequence(1294878);
  const ivyOnStone=['#a5b378','#bfb878','#99b36c','#a8b490','#c7b976'];
  const cornerIvy=[[0,-1,.49],[1,1,.71],[2,-1,.74],[4,-1,.35],[5,1,.69],[6,-1,.71],[8,-1,.75],[9,1,.58],[10,-1,.73],[10,1,.34]];
  for(const [step,side,along] of cornerIvy) {
    const edge=side>0?stair.right:stair.left;
    const front=stair.start+step*stair.tread;
    const top=.395+(step+1)*.145;
    for(let runner=0;runner<2+Number(step%3===0);runner++) {
      const z=front+stair.tread*along+(stairVines()-.5)*.064;
      const rootX=edge+side*(.058+.029*stairVines());
      const rootY=vergeSurface(rootX,z)+.003;
      const shoulderY=Math.max(top+.046,rootY+.034);
      const reach=.088+.13*stairVines();
      const drift=(runner-1)*.067+(stairVines()-.5)*.11;
      const root=[rootX,rootY,z], shoulder=[edge-side*.013,shoulderY,z+drift*.29];
      const tip=[edge-side*reach,top+.023,z+drift];
      rod(root,shoulder,.0018,twig,'landingEdge');
      rod(shoulder,tip,.0013,twig,'landingEdge');
      for(let j=0;j<5;j++) {
        const t=j/4, leafSize=(.031+.027*stairVines())*(1-.28*t);
        const midX=T.MathUtils.lerp(shoulder[0],tip[0],t);
        const midY=T.MathUtils.lerp(shoulder[1],tip[1],t);
        const midZ=T.MathUtils.lerp(shoulder[2],tip[2],t);
        const tilt=.14+.46*stairVines();
        const yaw=(j%2?1:-1)*(.78+.69*stairVines())+(side>0?Math.PI:0);
        const roll=(stairVines()-.5)*.61;
        const dx=Math.cos(yaw), dz=-Math.sin(yaw);
        const petiole=leafSize*.65, neckY=midY+petiole*tilt;
        rod([midX,midY,midZ],[midX+dx*petiole,neckY,midZ+dz*petiole],.0017,twig,'landingEdge');
        const center=petiole+leafSize*.78;
        instance(ivyLeaves[(step+runner+j)%7],ivyLeaf,midX+dx*center,neckY+leafSize*.78*tilt,midZ+dz*center,
          leafSize,leafSize*.78,leafSize*.85,roll,yaw,tilt,ivyOnStone[(step+runner+(j===4?1:0))%ivyOnStone.length],'landingEdge');
      }
    }
  }
  const driftTones=['#886c53','#ab8762','#725644','#bea68c','#796954','#8b8b68','#875637','#b7865d'];
  function driftLeaf(x,y,z,size,yaw,packed) {
    const form=Math.floor(driftRandom()*4);
    const hue=driftTones[Math.floor(driftRandom()*driftTones.length)];
    instance(curls[form],lawnLeaves,x,y,z,size,size*(packed?.37:.64),size*1.36,
      (driftRandom()-.46)*.30,yaw,(driftRandom()-.50)*.29,
      tint.set(hue).multiplyScalar((packed?.58:.81)+.36*driftRandom()),'treadDrifts');
  }
  for(let step=0;step<stair.count;step++) {
    const back=stair.start+(step+1)*stair.tread, y=.395+(step+1)*.145;
    const runs=step%3===0?3:2;
    for(let run=0;run<runs;run++) {
      const side=run===0?(driftRandom()<.63?1:-1):run===1?-1:1;
      const edge=side>0?stair.right:stair.left;
      const length=(run===0?.16:.053)+driftRandom()*(run===0?.31:.12);
      const offset=run===2?.18+.10*driftRandom():.008;
      const heading=side*(.91+.49*driftRandom());
      const depth=.029+driftRandom()*.089;
      for(let j=0;j<7+length*72;j++) {
        const along=driftRandom(), envelope=1-along*.73;
        const x=edge-side*(offset+along*length);
        const z=back-.015-driftRandom()**1.62*depth*envelope-.010*Math.sin(along*6.28);
        const size=.011+.041*driftRandom()**1.32;
        if(j%3===0) shadeContact(x,y+.0001,z,size*1.35,size*1.84,'treadDriftContact',heading);
        driftLeaf(x,y+.002+envelope*.004*driftRandom(),z,size,heading+(driftRandom()-.50)*3.9,j%4===0);
      }
    }
    const loose=2+Math.floor(driftRandom()*6);
    for(let j=0;j<loose;j++){
      const x=stair.left+(.14+.72*driftRandom())*stairWidth;
      const z=back-.033-driftRandom()*(stair.tread-.089);
      driftLeaf(x,y+.0025,z,.012+.025*driftRandom(),driftRandom()*6.28,false);
    }
  }
  const cheekWind=randomSequence(4878202);
  const cheekHues=['#b5ae66','#cfb06a','#a7a453','#819747','#d5ba8e','#997c5a','#b78e5c','#948845'];
  for(const [step,side,reach,depth] of [[0,1,.16,.28],[0,-1,.10,.14],[1,-1,.13,.22],
    [2,1,.095,.15],[3,-1,.15,.25],[4,-1,.18,.27],[5,1,.085,.19],[7,1,.115,.22],[8,-1,.10,.17]]) {
    const front=stair.start+step*stair.tread, surface=.395+(step+1)*.145;
    const edge=side>0?stair.right:stair.left;
    for(let i=0;i<32;i++) {
      const along=cheekWind(), spread=cheekWind()**1.5;
      const x=edge-side*((reach*(1-along*.53)+.044)*spread-.043);
      const z=front-.013+depth*along;
      const size=.020+.029*cheekWind(), hue=cheekHues[Math.floor(cheekWind()*cheekHues.length)];
      const y=x<stair.left||x>stair.right?vergeSurface(x,z):surface;
      const spill=Math.max(0,1-(z-front+.013)/.045);
      instance(curls[i%4],lawnLeaves,x,y+.002+.014*(1-spread)*cheekWind()-spill*.013,z,
        size,.62*size,size*1.18,-spill*.66+(cheekWind()-.5)*.49,cheekWind()*6.28,
        (cheekWind()-.5)*.70,hue,'treadDrifts');
    }
  }
  for(let j=0;j<225;j++) {
    const across=driftRandom(), x=stair.left+across*stairWidth;
    const depth=stair.start-(.008+driftRandom()**1.57*.21);
    const mound=.019+.042*(.5+.5*Math.cos(across*9.4+.28))**2;
    const lift=mound*(1-T.MathUtils.smoothstep(stair.start-depth,.014,.17))*driftRandom();
    const size=.018+.035*driftRandom();
    if(j%5===0) shadeContact(x,vergeSurface(x,depth),depth,size*1.9,size*2.7,'treadDriftContact',1.22);
    driftLeaf(x,vergeSurface(x,depth)+.004+lift,depth,size,1.22+(driftRandom()-.5)*4.9,lift<.015);
  }
  for(let i=0;i<480;i++) {
    const z=stairTop+.075+stairVines()**1.32*1.96;
    const center=17.58-.24*T.MathUtils.smoothstep(z,8.20,10.06)+.068*Math.sin(z*4.85);
    const side=i%2===0?-1:1;
    const across=.22+stairVines()**1.28*.52+.061*Math.sin(z*14.2);
    const x=center+across*side;
    if(x>site.width-.061) continue;
    const level=vergeSurface(x,z)+.008;
    const size=.011+.024*stairVines();
    if(i%5<2 && across>.28) {
      instance(shortGrass,grassBlade,x,level,z,.004,.025+.082*stairVines(),.016,
        .18,stairVines()*6.28,side*.26,i%3===0?'#88945b':'#75844e','landingEdge');
    } else {
      instance(curls[i%3],lawnLeaves,x,level,z,size,size*.47,size*1.13,
        -.22,stairVines()*6.28,(stairVines()-.5)*.33,oldLeaf[i%oldLeaf.length],'landingLitter');
    }
  }
  for(let i=0;i<5300;i++) {
    const z=3.79+vergeRandom()*3.43, side=vergeRandom()<.21?1:-1;
    const edge=side>0?site.stair.right:site.stair.left;
    const spread=side>0?.16:1.55+.21*Math.sin(z*3.4);
    const outward=vergeRandom()**1.47;
    const x=edge+side*(outward*spread-.008);
    const drift=.46+.22*Math.sin(z*8.9+x*6.2)+.15*Math.sin(z*16.1-x*14.8);
    if(vergeRandom()>drift*(1-.41*outward) || x>site.width-.025) continue;
    const size=.013+vergeRandom()**1.20*.044;
    const grade=(vergeSurface(x,z+.012)-vergeSurface(x,z-.012))/.024;
    const hue=oldLeaf[Math.floor(vergeRandom()*oldLeaf.length)];
    instance(curls[i%4],lawnLeaves,x,vergeSurface(x,z)+.006+vergeRandom()*.010,z,size,size*.46,size*1.41,
      -Math.atan(grade)+(vergeRandom()-.46)*.51,vergeRandom()*6.28,(vergeRandom()-.5)*.81,hue,'stairDuff');
  }
  for(let shoot=0;shoot<160;shoot++) {
    const z=3.97+vergeRandom()*2.95, edge=vergeRandom()<.18?site.stair.right:site.stair.left;
    const direction=edge===site.stair.right?1:-1, width=direction>0?.11:.75;
    const root=edge+direction*(.022+width*vergeRandom()**1.55);
    const angle=vergeRandom()*6.28,length=.09+vergeRandom()*.22;
    const size=.025+vergeRandom()*.024;
    for(let i=0;i<6;i++) {
      const t=i/5,x=root+Math.cos(angle)*length*t,pz=z+Math.sin(angle)*length*t;
      if(x>=site.width-.033 || (x-edge)*direction<.005) continue;
      const yaw=angle+(i%2===0?1:-1)*.91;
      const hue=liveLeaf[(shoot+Math.floor(vergeRandom()*3))%liveLeaf.length];
      const pitch=-.30+vergeRandom()*.70;
      if(shoot%4===0 || (shoot%3===0 && i>2)) continue;
      instance(curls[shoot%4],lawnLeaves,x,vergeSurface(x,pz)+.018+.016*Math.sin(t*Math.PI),pz,
        size*.85,size*.87,size*1.43,pitch,yaw,(i%2-.5)*.49,hue,'stairGroundcover');
    }
  }
  for(let i=0;i<370;i++) {
    const x=17.13+vergeRandom()*.92,z=4.18-vergeRandom()**1.8*.41;
    const swept=1-T.MathUtils.smoothstep(Math.abs(x-17.56),.13,.37);
    if(vergeRandom()<swept*.71) continue;
    const size=.016+.040*vergeRandom();
    instance(curls[i%4],lawnLeaves,x,vergeSurface(x,z)+.008,z,size,size*.53,size*1.39,
      (vergeRandom()-.50)*.5,vergeRandom()*6.28,(vergeRandom()-.50)*.6,oldLeaf[i%oldLeaf.length],'stairDuff');
  }
  for(let i=0;i<1600;i++) {
    const x=11.08+vergeRandom()*3.97,z=4.76+vergeRandom()*1.08;
    const patch=.44+.24*Math.sin(x*5.6+z*4.8)+.22*Math.cos(x*7.4-z*8.6);
    if(vergeRandom()>patch) continue;
    const y=vergeSurface(x,z),size=.014+.023*vergeRandom();
    const grade=(vergeSurface(x,z+.023)-vergeSurface(x,z-.023))/.046;
    if(i%3) {
      instance(curls[i%4],lawnLeaves,x,y+.006,z,size,size*.42,size*1.47,
        -Math.atan(grade),vergeRandom()*6.28,(vergeRandom()-.5)*.68,oldLeaf[i%oldLeaf.length],'stairDuff');
    } else {
      instance(shortGrass,grassBlade,x,y+.003,z,.008,.024+.040*vergeRandom(),.012,
        .15,vergeRandom()*6.28,.29,'#969148','grass');
    }
  }
  const meadowRandom=randomSequence(61733);
  const meadowTones=['#56663a','#63703d','#717d48','#858950','#9c9456','#b1a265','#b5a680'];
  for(let patch=0;patch<320;patch++) {
    const x=12.74+meadowRandom()*4.41, z=4.74+meadowRandom()*3.07;
    const stream=Math.sin(x*3.8+z*4.9)*.26+Math.cos(x*7.7-z*2.1)*.14;
    if(meadowRandom()>.53+stream || z>stoneFront(x)-.10) continue;
    const radius=.046+meadowRandom()*.089;
    const count=9+Math.floor(meadowRandom()*14);
    const bearing=meadowRandom()*Math.PI*2;
    for(let i=0;i<count;i++) {
      const direction=bearing+i*2.39996, spread=radius*Math.sqrt(meadowRandom());
      const px=x+Math.cos(direction)*spread, pz=z+Math.sin(direction)*spread;
      if(onStair(px,pz,.085)||inLawnBed(px,pz,.09)) continue;
      const y=vergeSurface(px,pz), length=.028+.098*meadowRandom()**1.65;
      const hue=meadowTones[Math.floor(meadowRandom()*meadowTones.length)];
      instance(blade,grassBlade,px,y+.002,pz,.002+.003*meadowRandom(),length,.061,
        (meadowRandom()-.27)*.64,direction,(meadowRandom()-.5)*.80,hue,'grass');
    }
  }
  await yieldBuild();
  const dryHerbs=await addUpperLitter({T,scene,rand:randomSequence,leafMap:pinnateMap,floorMap:leafMouldMap,yieldBuild,
    instance,terrain:yardMesh.geometry,groundMaterial:lawn,drapeToe,ivyEdgeOpening,stoneCap,wallEdge,stoneFront,stoneTop,onStair,inLawnBed,slats});

  for(let i=0;i<95;i++) {
    const x=left+.09+random()*(right-left-.18), z=back+.08+random()*(front-back-.16);
    if(x>6.8 && z>1.92) continue;
    const r=.023+random()*.031;
    const boardX=stepLeft+(x-left)/(right-left)*(right-stepLeft);
    instance(botanicalForms[i%2],botanical,boardX,.008,z,r,.008,r*.74,.06,random()*6.28,.08,'#a18e76','deckLitter');
  }

  const terraceLeafColors=['#cbac83','#b9885d','#d5ba95','#a27c54'];
  for(let i=0;i<11;i++) {
    const x=stepLeft+.06+random()*(stepWidth-.12), z=1.89+random()*.29, r=.012+random()*.028;
    instance(curls[i%2],botanical,x,.006,z,r,r*.75,r*.90,.06,random()*6.28,.16,
      terraceLeafColors[i%terraceLeafColors.length]);
  }

  function tree(x,y,z,h,width) {
    const fork=[x+(random()-.5)*.49,y+h*.56,z+(random()-.5)*.42];
    const seat=[x+(fork[0]-x)*.37,y+h*.23,z+(fork[2]-z)*.52];
    rod([x,y-.08,z],seat,.033*h,twig,'woodlandTrunks');
    rod(seat,fork,.025*h,twig,'woodlandTrunks');
    for(let b=0;b<8;b++){
      const a=b*2.39996;
      const spread=width*(.34+random()*.55);
      const tip=[x+Math.cos(a)*spread,y+h*(.68+random()*.31),z+Math.sin(a)*spread];
      rod([fork[0],y+h*(.47+random()*.11),fork[2]],tip,h*.012,twig,'woodlandTrunks');
      for(let j=0;j<6;j++){
        const q=j*2.39996+a, s=width*(.18+random()*.36);
        const attach=[tip[0]-.21*Math.cos(a),tip[1]-.28,tip[2]-.21*Math.sin(a)];
        const bud=[tip[0]+Math.cos(q)*s,tip[1]+(random()-.35)*h*.21,tip[2]+Math.sin(q)*s];
        rod(attach,bud,h*.005,twig,'woodlandTrunks');
        for(let l=0;l<34;l++){
          const r=.038+random()*.065;
          const az=random()*6.283, t=random()-.47;
          const a0=(.23+random()*.39)*width;
          foliage(bud[0]+Math.cos(az)*a0,bud[1]+t*a0,bud[2]+Math.sin(az)*a0,r,r*.25,r*.65,
            .40+random()*.55,'trees',leafGeo);
        }
      }
    }
  }
  for(const [x,z,h,w] of [[.1,12.8,4.6,1.72],[6.8,13.63,5.1,2.1],[12.4,15.2,5.6,2.3],[19.37,12.43,5.5,2.14]]) {
    await yieldBuild();
    tree(x,slope(z),z,h,w);
  }
  const distantGrowth=randomSequence(2047763);
  const sprayGrowth=randomSequence(492034);
  const twigSites=[];
  const specimenBranches=[];
  await yieldBuild();
  const oldGrowth=material('#dce4bc',{map:woodlandMap,alphaTest:.42,side:T.DoubleSide,roughness:.93,envMapIntensity:.28});
  oldGrowth.onBeforeCompile=shader=>{
    shader.vertexShader=shader.vertexShader.replace('#include <uv_vertex>', `#include <uv_vertex>
      float tile=floor(4.0*fract(sin(dot(instanceMatrix[3].xz,vec2(61.13,18.79)))*9173.41));
      vMapUv=(vMapUv+vec2(mod(tile,2.0),1.0-floor(tile*.5)))*.5;`);
  };
  const evergreenGrowth=oldGrowth.clone();
  evergreenGrowth.onBeforeCompile=oldGrowth.onBeforeCompile;
  evergreenGrowth.color.set('#aabb8f');
  const oldBark=material('#625646',{map:woodMap,roughness:.95});
  await buildStreet({ T, random: randomSequence(812035), yieldBuild, instance, boxGeo, stem: distantStem,
    spray: woodlandSpray, foliage: oldGrowth, evergreen: evergreenGrowth, base: lowerLaneHeight,
    verge: sideVerge, ridge: woodlandJoin, shade, houses });

  function woodlandOpening(x,z) {
    const center=17.56+.07*(z-11)+.34*Math.sin((z-11)*.57);
    return (1-T.MathUtils.smoothstep(Math.abs(x-center),.85,2.65))
      *T.MathUtils.smoothstep(z,11.06,12.4)*(1-T.MathUtils.smoothstep(z,23,28));
  }

  function growBoundaryCoppice() {
    const grow=randomSequence(9104875);
    const patches=new Map();
    const twigFinish=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
    const coppiceBark=['#554d46','#776b61','#726963','#5c5751','#83786a'].map(c=>new T.Color(c));
    const spray=new T.BufferGeometry();
    spray.setAttribute('position',new T.Float32BufferAttribute([
      -.56,-.39,-.07, 0,-.39,.10, .56,-.39,-.07,
      -.49,.56,.11, .04,.61,.27, .57,.52,.06,
    ],3));
    spray.setAttribute('uv',new T.Float32BufferAttribute([0,0,.5,0,1,0,0,1,.5,1,1,1],2));
    spray.setIndex([0,1,4,0,4,3,1,2,5,1,5,4]);
    spray.computeVertexNormals();
    const foliage=oldGrowth.clone();
    foliage.onBeforeCompile=oldGrowth.onBeforeCompile;
    const backCrown=foliage.clone();
    backCrown.onBeforeCompile=oldGrowth.onBeforeCompile;
    function reach(p,angle,radius,rise) {
      return [p[0]+radius*Math.cos(angle),p[1]+rise,p[2]+radius*Math.sin(angle)];
    }
    function stool(x,y,z,height,radius) {
      const sector=groveSection(x,z);
      const far=z>23||x>27;
      if(!patches.has(sector))patches.set(sector,{stems:[],colors:[]});
      const patch=patches.get(sector);
      const turn=grow()*Math.PI*2;
      const stemsPerStool=4+Math.floor(grow()*4);
      const bark=coppiceBark[Math.floor(grow()*coppiceBark.length)];
      const root=[x,y-.08,z];
      const age=.5+.5*Math.sin(1.7*x-.82*z);
      const sunFacing=-2.85;
      const leaning=x>site.width && z<site.depth?.10:far?.19:.26;
      const leanX=Math.cos(turn)*height*leaning, leanZ=Math.sin(turn)*height*leaning;
      const barkLight=.73+.24*age;
      function twig(a,b,baseWidth=0) {
        const dx=b[0]-a[0], dy=b[1]-a[1], dz=b[2]-a[2];
        const length=Math.hypot(dx,dy,dz);
        const radius=baseWidth || .006+length*.014, az=Math.atan2(dz,dx);
        const rx=Math.sin(az)*radius, rz=-Math.cos(az)*radius;
        patch.stems.push(a[0]+rx,a[1]+radius*.30,a[2]+rz,a[0]-rx,a[1]-radius*.30,a[2]-rz,...b);
        const exposure=barkLight*(.72+.28*Math.max(0,Math.cos(az+.83)));
        for(let i=0;i<3;i++)patch.colors.push(bark.r*exposure,bark.g*exposure,bark.b*exposure);
      }
      for(let stem=0;stem<stemsPerStool;stem++) {
        const heading=turn+stem*2.39996+.48*grow(), rise=height*(.55+.47*grow());
        const splay=radius*(.18+.65*grow())*(.70+.49*age);
        const knee=reach(root,heading,splay*.31,rise*(.20+.13*grow()));
        knee[0]+=leanX*.16;
        knee[2]+=leanZ*.16;
        const shoulder=reach(knee,heading+.45*(grow()-.5),splay*.69,rise*.32);
        shoulder[0]+=leanX*.39;
        shoulder[2]+=leanZ*.39;
        const crown=reach(shoulder,heading+.8*(grow()-.5),splay*.35,rise*.37);
        crown[0]+=leanX*.45;
        crown[2]+=leanZ*.45;
        const caliber=rise*(stem===0?.016+.005*age:.006+.004*age);
        rod(root,knee,caliber,oldBark,'distantWood');
        rod(knee,shoulder,caliber*.66,oldBark,'distantWood');
        rod(shoulder,crown,caliber*.43,oldBark,'distantWood');
        for(let fork=0;fork<5;fork++) {
          const t=.04+.89*fork/5;
          const base=shoulder.map((v,i)=>T.MathUtils.lerp(v,crown[i],t));
          const angle=heading+(fork%2?1:-1)*(.39+1.12*grow());
          const spread=radius*(.35+.63*grow())*(1-.41*t);
          const outward=.5+.5*Math.cos(angle-sunFacing);
          const joint=reach(base,angle,spread*.56,rise*(.046+.083*grow()));
          const tip=reach(joint,angle+.6*(grow()-.5),spread*.51,rise*(.06+.09*grow()));
          twig(base,joint,caliber*(.30-.12*t));
          twig(joint,tip,caliber*(.20-.08*t));
          for(let shoot=0;shoot<4;shoot++) {
            const parent=shoot<2?joint:tip;
            const bearing=angle+(shoot%2?1:-1)*(.34+.92*grow());
            const length=spread*(.29+.48*grow());
            const elbow=reach(parent,bearing,length*.48,rise*(.019+.061*grow()));
            const bud=reach(elbow,bearing+.8*(grow()-.5),length*.53,rise*(.018+.046*grow()));
            twig(parent,elbow);
            twig(elbow,bud);
            for(let spur=0;spur<3;spur++){
              const az=bearing+(spur-1)*(.62+.52*grow());
              const start=spur===0?elbow:bud;
              const end=reach(start,az,length*(.25+.46*grow()),rise*(.009+.046*grow()));
              if(spur<2 || !far && stem===0)twig(start,end);
            }
            const opening=woodlandOpening(bud[0],bud[2])*(1-T.MathUtils.smoothstep(bud[1]-y,3.8,6.1));
            const spreadLeaf=radius*(.42+.45*grow())*(1-.54*opening);
            const shell=.20+.38*outward+.23*t+.19*(shoot/3);
            const light=(.32+.25*grow()+shell*.74)*(height<3.4?1.10:1);
            tint.setRGB(light*(.78+.28*shell),light*(.94+.08*grow()),light*(1.02-.25*shell));
            const width=spreadLeaf*(.77+.42*grow());
            const pitch=.69+grow()*.95, yaw=-bearing+.45*grow(), roll=(grow()-.5)*1.06;
            if(opening>.50 && shoot!==3)continue;
            if(x>site.width && bud[2]<site.depth && bud[0]-width*.63<site.width+.26)continue;
            instance(spray,far?backCrown:foliage,bud[0],bud[1],bud[2],width,spreadLeaf*.82,spreadLeaf,
              pitch,yaw,roll,tint,far?'backCrown':'coppiceLeaves');
          }
        }
      }
    }
    function belt(start,end,count,width,minHeight,heightRange,spread) {
      for(let i=0;i<count;i++) {
        const t=(i+.13+.73*grow())/count;
        const x=T.MathUtils.lerp(start[0],end[0],t)+width*(grow()-.5);
        const z=T.MathUtils.lerp(start[1],end[1],t)+width*(grow()-.5);
        const ground=x>=-5&&x<=23&&z>11?woodlandJoin(x,z):lowerLaneHeight(x,z);
        stool(x,ground,z,minHeight+grow()*heightRange,spread*(.77+.53*grow()));
      }
    }
    belt([-7,26],[28,26],20,4.7,7.2,5.1,3.8);
    belt([30,-3],[29,23],15,3.5,8.5,6.6,4.1);
    belt([-5,16],[23,17],22,3.3,3.3,3.9,2.1);
    belt([22,4],[24,18],12,1.9,4.4,4.1,2.3);
    belt([1.3,12.4],[14.5,12.9],10,1.15,1.48,1.88,1.32);
    for(const [x,z,height,span] of [[-.9,16.3,1.56,1.5],[1.0,18.1,1.14,1.78],
      [3.4,15.2,1.37,1.8],[5.3,17.4,1.19,1.6],[7.2,14.2,1.52,1.85],
      [8.8,16.1,1.36,1.7],[10.5,17.3,1.70,2.0],[12.4,14.6,1.40,1.65],
      [14.2,17.7,1.42,1.7],[20.1,14.2,1.32,1.7],[22.3,16.6,1.50,1.8]]) {
      stool(x,woodlandGround(x,z),z,height,span);
    }
    const lateralGrowth=randomSequence(987204);
    for(const [x,z,height,span] of [[2.3,14.4,3.8,1.9],[6.5,13.2,3.25,1.85],
      [10.55,13.7,3.8,2.4],[14.5,14.6,4.35,2.75],[19.9,15.2,3.9,2.1]]) {
      const base=[x,woodlandGround(x,z)-.06,z];
      const phase=lateralGrowth()*Math.PI*2;
      for(let leader=0;leader<3;leader++) {
        const az=phase+leader*2.39, h=height*(1-.18*leader), r=span*(.57+.20*leader);
        const heel=reach(base,az,r*.23,h*.28);
        const fork=reach(heel,az-.22,r*.33,h*.24);
        const head=reach(fork,az+.42,r*.27,h*.42);
        const gauge=h*(.017+.003*lateralGrowth());
        rod(base,heel,gauge,oldBark,'distantWood');
        rod(heel,fork,gauge*.79,oldBark,'distantWood');
        rod(fork,head,gauge*.52,oldBark,'distantWood');
        for(let limb=0;limb<4;limb++) {
          const t=.16+.18*limb;
          const root=fork.map((v,i)=>T.MathUtils.lerp(v,head[i],t));
          const angle=az+(limb%2?1:-1)*(.68+.56*lateralGrowth());
          const reachOut=r*(.75+.39*lateralGrowth())*(1-.31*t);
          const joint=reach(root,angle,reachOut*.62,h*(.05+.054*lateralGrowth()));
          const tip=reach(joint,angle+.33,reachOut*.46,h*.13);
          rod(root,joint,gauge*.44,oldBark,'distantWood');
          rod(joint,tip,gauge*.26,oldBark,'distantWood');
          for(let shoot=0;shoot<5;shoot++) {
            const f=.17+.20*shoot, bearing=angle+(shoot%2?1:-1)*(.5+.47*lateralGrowth());
            const seat=joint.map((v,i)=>T.MathUtils.lerp(v,tip[i],f));
            const bud=reach(seat,bearing,reachOut*(.16+.16*lateralGrowth()),h*(.044+.05*lateralGrowth()));
            rod(seat,bud,gauge*.11,oldBark,'distantWood');
            const extent=.31+.23*lateralGrowth();
            const topLight=.60+.27*f+.18*Math.cos(angle+2.85);
            tint.setRGB(topLight*.94,topLight,topLight*.83);
            instance(spray,foliage,bud[0],bud[1],bud[2],extent*1.33,extent,extent,
              1.15+.34*lateralGrowth(),-bearing,.22*(lateralGrowth()-.5),tint,'coppiceLeaves');
          }
        }
      }
    }
    for(const {stems,colors} of patches.values()) {
      const twigs=new T.BufferGeometry();
      twigs.setAttribute('position',new T.Float32BufferAttribute(stems,3));
      twigs.setAttribute('color',new T.Float32BufferAttribute(colors,3));
      const mesh = new T.Mesh(twigs, twigFinish);
      mesh.layers.set(woodlandLayer);
      scene.add(mesh);
    }
    return {coppiceLeaves:foliage,backCrown};
  }
  const {coppiceLeaves,backCrown}=growBoundaryCoppice();
  await yieldBuild();

  function growBoundaryFirs() {
    const grow=randomSequence(28715);
    const points=[], colors=[];
    for(let pair=0;pair<5;pair++) {
      const t=pair*.17;
      for(const side of [-1,1]) {
        const reach=(.22+.12*grow())*(1-.82*t), end=t+.20+.08*grow();
        points.push(-side*.026,-.10*t*t,t+.095,side*.006,-.08*t*t,t,
          side*reach,-.13*t*t-reach*.45,end);
        for(const light of [.82,.68,1])colors.push(light,light,light);
      }
    }
    const needles=new T.BufferGeometry();
    needles.setAttribute('position',new T.Float32BufferAttribute(points,3));
    needles.setAttribute('color',new T.Float32BufferAttribute(colors,3));
    const firFinish=new T.MeshBasicMaterial({vertexColors:true,side:T.DoubleSide});
    for(const [x,z,height,span] of [[27,4,11.8,3.8],[26.3,9.3,13.2,3.6],[29.6,14.4,11.3,3.9],
      [22.7,20.5,8.6,2.7],[19.8,23,10.8,3.1],[-1.9,22.2,9.1,3.1]]) {
      const ground=x>23?lowerLaneHeight(x,z):woodlandJoin(x,z);
      const foot=[x,ground,z], peak=[x+.29,ground+height,z-.18];
      rod(foot,peak,height*.009,oldBark,'distantWood');
      const phase=grow()*Math.PI*2;
      for(let tier=0;tier<10;tier++) {
        const t=.18+tier*.08;
        for(let branch=0;branch<6;branch++) {
          const az=phase+tier*1.72+branch*2.39996+.34*grow();
          const reach=span*(1-t)*(.93+.56*grow()), rise=height*(.046+.036*grow());
          const y=ground+height*(t+(grow()-.5)*.032);
          const dx=Math.cos(az), dz=Math.sin(az);
          const root=[x+.29*t,y,z-.18*t];
          const middle=[root[0]+dx*reach*.52,y-rise*.98,root[2]+dz*reach*.52];
          rod(root,middle,.004*height*(1-t),oldBark,'distantWood');
          rod(middle,[root[0]+dx*reach,y-rise*.52,root[2]+dz*reach],.0021*height*(1-t),oldBark,'distantWood');
          for(let shoot=0;shoot<4;shoot++) {
            const f=.07+shoot*.23;
            for(const side of [-1,1]) {
              tint.set(tier%4===0?'#384d45':'#43594c').multiplyScalar(.69+.40*grow()+.12*f);
              const size=reach*(.62+.15*grow())*(1-f*.70);
              instance(needles,firFinish,x+.29*t+dx*reach*f,y-rise*Math.sin(f*2.6),z-.18*t+dz*reach*f,
                size,size,size,.16+.15*grow(),Math.PI/2-az-side*(.42+.37*grow()),(grow()-.5)*.51,tint,'firNeedles');
            }
          }
        }
      }
    }
  }
  growBoundaryFirs();

  function woodlandTree(x,y,z,height,span,understory=false,evergreen=false) {
    const turn=distantGrowth()*Math.PI*2;
    const bow=[x+(distantGrowth()-.5)*.35,y+height*.22,z+(distantGrowth()-.5)*.52];
    const trunk=[bow[0]+(distantGrowth()-.5)*.79,y+height*(understory?.29:.43),bow[2]+(distantGrowth()-.5)*.83];
    const peak=[trunk[0]+Math.cos(turn)*span*.40,y+height*.95,trunk[2]+Math.sin(turn)*span*.35];
    const stem=height*(.010+.006*distantGrowth());
    const hue=.5+.5*Math.sin(x*3.1+z*.74);
    rod([x,y-.055,z],bow,stem,oldBark,'distantWood');
    rod(bow,trunk,stem*.81,oldBark,'distantWood');
    rod(trunk,peak,stem*.51,oldBark,'distantWood');
    const arms=5+Math.floor(distantGrowth()*3);
    for(let arm=0;arm<arms;arm++) {
      const bearing=turn+arm*2.39996+.23*distantGrowth(), joint=arm/arms;
      const spread=span*(.46+.47*distantGrowth())*(1-.41*joint);
      const root=trunk.map((value,i)=>T.MathUtils.lerp(value,peak[i],joint*.72));
      const tip=[root[0]+Math.cos(bearing)*spread,root[1]+height*(.085+.085*distantGrowth()),root[2]+Math.sin(bearing)*spread];
      const elbow=[T.MathUtils.lerp(root[0],tip[0],.47)+Math.sin(bearing)*spread*.13,
        T.MathUtils.lerp(root[1],tip[1],.26),T.MathUtils.lerp(root[2],tip[2],.47)-Math.cos(bearing)*spread*.13];
      const caliber=.0085*height*(1-.48*joint);
      rod(root,elbow,caliber,oldBark,'distantWood');
      rod(elbow,tip,caliber*.67,oldBark,'distantWood');
      for(let spray=0;spray<3;spray++) {
        const heading=bearing+(spray-1)*1.28;
        const radius=span*(.25+.21*distantGrowth());
        const bud=[tip[0]+Math.cos(heading)*radius*(.21+.53*distantGrowth()),
          tip[1]+height*(.021+.042*distantGrowth()),tip[2]+Math.sin(heading)*radius*(.21+.52*distantGrowth())];
        rod(tip,bud,.0037*height,oldBark,'distantWood');
        if(!evergreen) twigSites.push([bud,heading,radius]);
        const opening=woodlandOpening(bud[0],bud[2])*(1-T.MathUtils.smoothstep(bud[1]-y,4.1,6.2));
        for(let l=0;l<4;l++) {
          const az=heading+l*2.39996+.58*sprayGrowth();
          const spread=radius*(.21+.53*sprayGrowth());
          const size=radius*(.79+.58*sprayGrowth())*(1-.65*opening);
          const exposure=.5+.5*Math.cos(az+2.85);
          const light=.37+.23*sprayGrowth()+.46*exposure+.20*joint;
          tint.setRGB(light*(.84+.18*hue),light,light*(.99-.20*hue));
          const py=bud[1]+radius*(.49*sprayGrowth()-.19);
          const pitch=(sprayGrowth()-.5)*1.58, roll=(sprayGrowth()-.5)*1.28;
          if(opening>.52 && l>0)continue;
          instance(woodlandSpray,evergreen?evergreenGrowth:oldGrowth,bud[0]+spread*Math.cos(az),py,
            bud[2]+spread*Math.sin(az),size,size*(understory?.86:1.04),size,pitch,az,roll,tint,evergreen?'evergreenCrown':'distantCrown');
        }
      }
    }
  }
  for(const [a,b,count] of [[[-7,15],[24,18],16],[[-13,-3],[-9,15],10],[[22,4],[25,16],7]]) {
    for(let i=0;i<count;i++) {
      const t=(i+.28+.43*distantGrowth())/count;
      const x=T.MathUtils.lerp(a[0],b[0],t)+(distantGrowth()-.5)*2.21;
      const z=T.MathUtils.lerp(a[1],b[1],t)+(distantGrowth()-.5)*2.34;
      const ground=x>-5&&x<23&&z>11?slope(z)-.02+.03*(z-site.depth)+.06*Math.sin(x*.45)
        :-2.95+.035*x+.055*z+.32*Math.sin((x+z)*.17);
      woodlandTree(x,ground,z,4.7+distantGrowth()*5.2,1.53+distantGrowth()*1.81);
    }
  }
  for(const [first,last,count] of [[[-7,12.4],[19.1,14.1],15],[[-11,1.5],[-5.9,12.4],10],[[19.9,4.5],[20.7,12.3],7]]) {
    for(let row=0;row<count;row++) {
      const t=(row+.18+.56*distantGrowth())/count;
      const x=T.MathUtils.lerp(first[0],last[0],t)+(distantGrowth()-.5)*1.61;
      const z=T.MathUtils.lerp(first[1],last[1],t)+(distantGrowth()-.5)*1.36;
      const ground=x>-5&&x<23&&z>11?slope(z)-.02+.03*(z-site.depth)+.06*Math.sin(x*.45)
        :-2.95+.035*x+.055*z+.32*Math.sin((x+z)*.17);
      woodlandTree(x,ground,z,1.53+distantGrowth()*2.36,.98+distantGrowth()*1.01,true);
    }
  }
  for(let i=0;i<17;i++) {
    const x=-4.5+i*1.58+(distantGrowth()-.5)*1.46, z=20.1+distantGrowth()*2.68;
    woodlandTree(x,woodlandGround(x,z),z,1.24+distantGrowth()*2.72,1.11+distantGrowth()*1.23,true);
  }
  for(let i=0;i<14;i++) {
    const x=-9.2+i*2.9+(distantGrowth()-.5)*1.8,z=26.2+distantGrowth()*4.6;
    const floor=x>-5&&x<23?woodlandGround(x,z):-2.95+.035*x+.055*z+.32*Math.sin((x+z)*.17);
    woodlandTree(x,floor,z,4.7+distantGrowth()*5.28,1.87+distantGrowth()*1.80);
  }
  for(const [x,z,height,span,evergreen] of [[15.08,11.93,2.52,1.25,true],[16.13,13.21,3.77,1.45,false],
    [18.80,13.07,1.80,.99,true],[19.68,12.02,2.94,1.38,true],[18.54,13.43,4.56,1.82,false],
    [21.72,10.36,2.85,1.43,true],[20.82,13.87,4.19,1.68,false]]) {
    woodlandTree(x,woodlandGround(x,z),z,height,span,true,evergreen);
  }
  for(let i=0;i<9;i++) {
    const x=1.3+i*1.72+(distantGrowth()-.5)*.8,z=16.8+distantGrowth()*2.9;
    woodlandTree(x,woodlandGround(x,z),z,1.25+distantGrowth()*1.34,.88+distantGrowth()*.44,true,true);
  }
  const landingGrowth=randomSequence(4878317);
  const landingPlants=[
    [16.43,11.36,1.22,.72],[17.88,16.28,1.51,1.09],[18.79,11.35,1.91,.86],
    [18.64,14.61,1.32,.81],[17.08,17.84,1.19,.92],[16.36,11.84,2.61,1.06],
    [19.42,11.26,2.48,1.06],[15.41,11.24,1.65,.78],
  ];
  for(const [x,z,height,span] of landingPlants) {
    const base=woodlandGround(x,z);
    const turn=landingGrowth()*Math.PI*2;
    for(let shoot=0;shoot<8;shoot++) {
      const bearing=turn+shoot*2.39996, reach=span*(.42+.44*landingGrowth());
      const bend=height*(.45+.50*landingGrowth());
      const rx=Math.cos(bearing)*reach,rz=Math.sin(bearing)*reach;
      const knee=[x+.24*rx,base+.42*bend,z+.24*rz];
      const tip=[x+rx,base+bend,z+rz];
      const width=.005+.007*landingGrowth();
      rod([x,base-.035,z],knee,width,oldBark,'distantWood');
      rod(knee,tip,width*.55,oldBark,'distantWood');
      for(let spray=0;spray<7;spray++) {
        const along=.26+.74*spray/6, spread=(.12+.17*landingGrowth())*span;
        const heading=bearing+(spray%2===0?1:-1)*(.73+.61*landingGrowth());
        const px=T.MathUtils.lerp(knee[0],tip[0],along)+spread*Math.cos(heading);
        const pz=T.MathUtils.lerp(knee[2],tip[2],along)+spread*Math.sin(heading);
        const py=T.MathUtils.lerp(knee[1],tip[1],along)+spread*.19;
        const size=(.32+.28*landingGrowth())*span*(.71+.30*(1-along));
        tint.setRGB(.63+.18*landingGrowth(),.73+.16*landingGrowth(),.63+.14*landingGrowth());
        const evergreen=shoot%3!==0;
        instance(woodlandSpray,evergreen?evergreenGrowth:oldGrowth,px,py,pz,size,size*.83,size,
          .29+.78*landingGrowth(),heading,(landingGrowth()-.5)*.95,tint,evergreen?'landingEvergreen':'landingLeaves');
      }
    }
  }
  const vergeGrowth=randomSequence(428317);
  const vergePalette=['#8b9862','#738451','#7d8f5d','#8d905c','#667d51'];
  const vergePatches=[
    [-2.7,8.8,1.1,.72],[-1.42,10.85,1.12,.66],[-4.5,12.1,1.58,1.03],
    [.7,10.87,.91,.45],[3.57,11.86,1.38,.67],[6.68,12.72,1.82,.73],
    [8.78,11.49,.78,.42],[11.03,13.55,1.34,.66],[14.12,12.02,1.36,.54],
    [17.33,13.52,1.32,.82],[20.5,11.12,1.12,.70],[19.9,8.3,.91,.51],[-1.9,14.4,1.62,1.12],
    [2.4,16.7,1.72,1.35],[8.95,16.04,1.96,1.20],[14.22,17.38,1.47,.96],
  ];
  function vergePlantHeight(x,z) {
    if(z>=site.depth) return woodlandJoin(x,z);
    if(x<0 || x>site.width) return sideVerge(x,z);
    return vergeSurface(x,z);
  }
  for(const [cx,cz,span,height] of vergePatches) {
    await yieldBuild();
    const turn=vergeGrowth()*Math.PI*2;
    for(let i=0;i<32;i++) {
      const angle=turn+i*2.39996, spread=span*Math.sqrt(vergeGrowth());
      const x=cx+Math.cos(angle)*spread, z=cz+Math.sin(angle)*spread*.77;
      if(z<site.depth && x>=0 && x<=site.width && (z<10.35 || x>13.7)) continue;
      const base=vergePlantHeight(x,z);
      const rise=height*(.18+.61*(1-spread/span))*(.64+.51*vergeGrowth());
      const size=(.22+.33*vergeGrowth())*(.63+.29*span);
      const color=vergePalette[Math.floor(vergeGrowth()*vergePalette.length)];
      const evergreen=i%3===0;
      instance(woodlandSpray,evergreen?evergreenGrowth:oldGrowth,x,base+rise,z,
        size,size*(.71+.30*vergeGrowth()),size,.39+vergeGrowth()*.74,angle,(vergeGrowth()-.5)*.81,color,
        evergreen?'vergeEvergreen':'vergeBrush');
    }
    for(let i=0;i<48;i++) {
      const angle=vergeGrowth()*6.28, spread=Math.sqrt(vergeGrowth())*span*1.65;
      const x=cx+Math.sin(angle)*spread, z=cz+Math.cos(angle)*spread*.72;
      if(z<site.depth && x>=0 && x<=site.width && (z<10.44 || x>13.7)) continue;
      const base=vergePlantHeight(x,z);
      const height=.14+vergeGrowth()*.24;
      const size=.017+vergeGrowth()*.024;
      instance(lawnTuft,lawnShoot,x,base-.009,z,size,height,size,.18,angle,.21,
        vergePalette[i%vergePalette.length],'vergeGrass');
    }
  }
  for(let patch=0;patch<49;patch++) {
    const cx=.18+9.32*vergeGrowth();
    const trail=9.78+.24*Math.sin(cx*.71);
    const cz=trail+(patch%3===0?-1:1)*(.49+.66*vergeGrowth());
    const spread=.20+.43*vergeGrowth();
    for(let i=0;i<19;i++) {
      const angle=vergeGrowth()*6.28, radius=Math.sqrt(vergeGrowth())*spread;
      const x=Math.max(.08,cx+Math.cos(angle)*radius), z=cz+Math.sin(angle)*radius*.68;
      if(Math.abs(z-9.78-.24*Math.sin(x*.71))<.32) continue;
      const blade=.013+.026*vergeGrowth();
      const height=.07+.18*vergeGrowth();
      instance(lawnTuft,lawnShoot,x,vergePlantHeight(x,z)-.009,z,blade,height,blade,
        .18,angle,.21,vergePalette[(patch+i)%vergePalette.length],'vergeGrass');
    }
  }
  await yieldBuild();
  const canopyLeaves=[];
  const treeMaterials = new Set();
  treeAsset.scene.traverse(node => { if (node.isMesh) treeMaterials.add(node.material); });
  for (const finish of treeMaterials) animateInWind(finish, `
    float scale=length(modelMatrix[1].xyz);
    float reach=smoothstep(.45,4.55,position.y*scale);
    float phase=windTime*1.35+modelMatrix[3].x*.62+modelMatrix[3].z*.28;
    float sway=reach*smoothstep(.17,1.0,windStrength)/scale;
    transformed.x+=sway*(.028+.052*sin(phase));
    transformed.z+=sway*.032*cos(phase);`);
  for(const [x,z,scale,heading,level,showInOverview=false] of [
    [1.14,8.32,1.18,.88,.88,true],[4.95,9.02,1.31,2.03],[8.37,9.44,1.17,4.52],
    [12.42,10.95,1.38,1.3],[15.65,11.24,.93,2.85,woodlandJoin(15.65,11.24)-.055,true],
    [19.2,8.45,1.33,4.13],[-.65,6.11,1.48,2.26],
    [-2.4,7.27,1.36,3.68],[4.13,13.2,1.12,2.72],
    [12.32,13.4,1.29,.89],
    [13.5,-1.7,1.24,2.61,-2.62],[15.4,-4.8,.89,.56,lowerLaneHeight(15.4,-4.8)]]) {
    const specimen=treeAsset.scene.clone(true);
    specimen.position.set(x,level ?? slope(z)-.083,z);
    specimen.scale.setScalar(scale);
    specimen.rotation.y=heading;
    specimen.traverse(node=>{
      if(!node.isMesh) return;
      node.castShadow=node.receiveShadow=true;
      if (z > 5 && !showInOverview) node.layers.set(woodlandLayer);
      if(node.material.name==='tree_small_02_leaves') canopyLeaves.push(node);
      if(node.material.name==='tree_small_02_branches') specimenBranches.push({node,specimen,x,z,scale});
    });
    scene.add(specimen);
    if(z>5) for(let j=0;j<20;j++) {
      const a=j*2.39996, r=(.57+scrubRandom()*.82)*scale, high=2.23+scrubRandom()*1.34;
      instance(thickets[2],thicket,x+Math.sin(a)*r,specimen.position.y+high*scale,z+Math.cos(a)*r,
        .33*scale,.24*scale,.31*scale,(scrubRandom()-.5)*1.8,a,(scrubRandom()-.5)*1.6,'#909e75','broadleafCrown');
    }
  }

  await yieldBuild();
  scene.updateMatrixWorld(true);
  const canopyBounds=canopyLeaves.map(mesh=>{
    const bounds=new T.Box3().setFromObject(mesh);
    const center=bounds.getCenter(new T.Vector3());
    const size=bounds.getSize(new T.Vector3());
    const radiusSquared=(size.x*size.z+size.x*size.y+size.z*size.y)/12;
    return {center,radiusSquared};
  });
  const receivers = new Set();
  scene.traverse(mesh=>{
    if(!mesh.isMesh) return;
    const finishes=Array.isArray(mesh.material)?mesh.material:[mesh.material];
    if(!finishes.some(finish=>canopyReceivers.has(finish))) return;
    receivers.add(mesh.geometry);
  });
  // Keep the vertex loop synchronous for the JIT. Yield between blocks so
  // the largest ivy bed cannot delay the loading animation or Cancel.
  function shadeCanopy(points, cover, start, end) {
    for(let i=start;i<end;i++) {
      const x=points.getX(i), y=points.getY(i), z=points.getZ(i);
      let visibleSky=1;
      for (let j=0;j<canopyBounds.length;j++) {
        const {center,radiusSquared}=canopyBounds[j];
        const height=center.y-y;
        if(height<=0) continue;
        const dx=center.x-x, dz=center.z-z;
        const distanceSquared=dx*dx+height*height+dz*dz;
        const coverage=radiusSquared/(distanceSquared+radiusSquared);
        visibleSky*=1-.91*coverage*height/Math.sqrt(distanceSquared);
      }
      cover[i]=Math.round(255*T.MathUtils.smoothstep(1-visibleSky,.15,.69));
    }
  }
  for (const geometry of receivers) {
    const points=geometry.attributes.position;
    const cover=new Uint8Array(points.count);
    for(let i=0;i<points.count;i+=32768) {
      await yieldBuild();
      shadeCanopy(points,cover,i,Math.min(i+32768,points.count));
    }
    geometry.setAttribute('canopyCover',new T.BufferAttribute(cover,1,true));
  }

  // Index only the garden graph after woodland material cloning. Autumn
  // lazily adds one mesh and registers it through the same path.
  const meshes = [];
  const geometries = new Set();
  const materials = new Set();
  const textures = new Set([...assetTextures, pressedLeaves.value, plantShade.value, courtyardReflection, shadeMap]);
  // Reuse woodland shaders on matching foreground materials, leaving
  // their cutaway disabled. Three still keys the actual shader defines.
  const opaque = { value: 1 };
  const woodlandPrograms = new Set();
  function woodlandProgram(finish) {
    return [finish.type, finish.side, finish.vertexColors, !!finish.map,
      !!finish.normalMap, !!finish.bumpMap, finish.flatShading, finish.fog, finish.alphaTest > 0,
      finish.customProgramCacheKey()].join('/');
  }
  function registerMesh(node) {
    if (!node.isMesh) return;
    meshes.push(node);
    geometries.add(node.geometry);
    for (const finish of Array.isArray(node.material) ? node.material : [node.material]) {
      if (materials.has(finish)) continue;
      materials.add(finish);
      for (const value of Object.values(finish)) if (value?.isTexture) textures.add(value);
      if (node === skyDome) continue;
      if (woodlandPrograms.has(woodlandProgram(finish))) fadeMaterial(finish, opaque, true);
      tintDaylight(finish);
    }
  }

  let exposedTwigs;
  function makeAutumnTwigs() {
    const twigGrowth=randomSequence(173086);
    const autumnWood=[];
    function twigSegment(a,b,radius) {
      const dx=b[0]-a[0],dz=b[2]-a[2],length=Math.hypot(dx,dz)||1;
      const rx=-dz/length*radius,rz=dx/length*radius;
      autumnWood.push(a[0]+rx,a[1],a[2]+rz,a[0]-rx,a[1],a[2]-rz,b[0],b[1],b[2],
        a[0],a[1]+radius,a[2],a[0],a[1]-radius,a[2],b[0],b[1],b[2]);
    }
    function terminalSpray(start,heading,reach) {
      const extend=(point,azimuth,length,rise)=>[
        point[0]+Math.cos(azimuth)*length, point[1]+length*rise, point[2]+Math.sin(azimuth)*length,
      ];
      const rise=.25+twigGrowth()*.85;
      const knee=extend(start,heading,reach*(.42+.2*twigGrowth()),rise);
      const tip=extend(knee,heading+(twigGrowth()-.5)*.8,reach*.68,rise+.18);
      twigSegment(start,knee,.016*reach);
      twigSegment(knee,tip,.014*reach);
      for(const side of [-1,1]) {
        const turn=heading+side*(.42+.76*twigGrowth());
        const base=side<0?knee:tip;
        const bud=extend(base,turn,reach*(.31+.3*twigGrowth()),rise+.12);
        const end=extend(bud,turn+side*(.26+.26*twigGrowth()),reach*.29,rise+.18);
        twigSegment(base,bud,.011*reach);
        twigSegment(bud,end,.008*reach);
      }
    }
    for(const [bud,heading,radius] of twigSites) terminalSpray(bud,heading,radius*(.66+.44*twigGrowth()));
    for(const {node,specimen,x,z,scale} of specimenBranches) {
      specimen.updateMatrixWorld(true);
      const vertices=node.geometry.getAttribute('position'), point=new T.Vector3(), ends=new Map();
      for(let i=0;i<vertices.count;i+=3) {
        point.fromBufferAttribute(vertices,i).applyMatrix4(node.matrixWorld);
        const dx=point.x-x,dz=point.z-z,range=dx*dx+dz*dz;
        const sector=Math.floor((Math.atan2(dz,dx)+Math.PI)*2);
        const layer=Math.floor((point.y-specimen.position.y)/(scale*.45));
        const key=layer*16+sector;
        if(range>(ends.get(key)?.range??.12)) ends.set(key,{range,point:point.toArray()});
      }
      for(const {point} of ends.values()) {
        terminalSpray(point,Math.atan2(point[2]-z,point[0]-x),scale*(.34+.58*twigGrowth()));
      }
    }
    const twigGeometry=new T.BufferGeometry();
    twigGeometry.setAttribute('position',new T.Float32BufferAttribute(autumnWood,3));
    twigSites.length=0;
    specimenBranches.length=0;
    return new T.Mesh(twigGeometry,new T.MeshBasicMaterial({
      color:'#625d52', side:T.DoubleSide,
    }));
  }

  const overviewWoodland = new Set(['distantWood', 'distantCrown', 'coppiceLeaves', 'backCrown', 'firNeedles',
    'evergreenCrown', 'broadleafCrown', 'landingEvergreen', 'landingLeaves', 'trees', 'woodlandTrunks']);
  for(const { geometry, finish, group, instances } of bins.values()) {
    await yieldBuild();
    if (group && group!=='terraceVines') {
      const sample=randomSequence(5927+instances.length);
      for (let i=instances.length-1;i>0;i--) {
        const j=Math.floor(sample()*(i+1));
        [instances[i],instances[j]]=[instances[j],instances[i]];
      }
    }
    const mesh=new T.InstancedMesh(geometry,finish,instances.length);
    mesh.castShadow = finish!==contactMaterial && !['streetscape','grass','herbs','ivy','ivyMat','trees','herbFlowers','livingBank','forestDuff','vergeEvergreen','vergeBrush','vergeGrass','bowlLitter','upperUnderstory','treadDrifts','stairEdgeLeaves','slopeLeaves','slopeDrifts','upperLitter','bedLitter','bedMargins','fallenLeaves','deckLitter','trappedLeaves','lawnRim','rimLitter','marginPerennial','grit','lavender','lavenderFlowers','peppermint','lawnLitter','distantCrown','distantWood','coppiceLeaves','backCrown','firNeedles','evergreenCrown','landingEvergreen','landingLeaves','landingEdge','landingLitter','bankLeafLitter'].includes(group);
    mesh.receiveShadow = finish!==contactMaterial;
    if (overviewWoodland.has(group)) mesh.layers.set(woodlandLayer);
    instances.forEach(([matrix,color],i)=>{
      mesh.setMatrixAt(i,matrix);
      mesh.setColorAt(i,color);
    });
    mesh.computeBoundingSphere();
    scene.add(mesh);
    if(group) {
      if(!seasonal.has(group)) seasonal.set(group,[]);
      seasonal.get(group).push(mesh);
    }
  }

  // The packed instance attributes now own these transforms and colours.
  bins.clear();

  function fill(group, fraction) {
    for(const mesh of seasonal.get(group) ?? []) {
      mesh.count = Math.round(mesh.instanceMatrix.count*fraction);
      mesh.visible = mesh.count>0;
    }
  }

  let season;
  let day = 1, twilight = 1;
  function setTime(hour) {
    if (!Number.isFinite(hour)) return;
    const { smoothstep } = T.MathUtils;
    const light = smoothstep(hour, 7, 8.5) * (1 - smoothstep(hour, 16.1, 17.5));
    const sky = smoothstep(hour, 5.7, 7) * (1 - smoothstep(hour, 17.5, 19));
    if (day === light && twilight === sky) return;
    day = light;
    twilight = sky;
    lightGarden();
  }

  function lightGarden() {
    const name = season, look = seasons[name];
    const blend = (noon, dusk, night) => new T.Color(noon)
      .lerp(new T.Color(dusk), 1 - day).lerp(new T.Color(night), 1 - twilight);
    scene.background.copy(blend(look.sky, '#e6ab8c', '#243759'));
    scene.fog.color.copy(scene.background);
    const zenith = new T.Color(look.sky).lerp(new T.Color('#679ec8'), name==='summer'?.63:.36);
    const horizon = new T.Color(look.sky).lerp(new T.Color('#f6f1e4'),.54);
    const skywash=skyContext.createLinearGradient(0,0,0,256);
    skywash.addColorStop(0, blend(zenith, '#544f83', '#080f28').getStyle());
    skywash.addColorStop(.48, scene.background.getStyle());
    skywash.addColorStop(.58, blend(horizon, '#ffd4a7', '#445071').getStyle());
    skywash.addColorStop(1,scene.background.getStyle());
    skyContext.fillStyle=skywash;
    skyContext.fillRect(0,0,512,256);
    skyContext.globalAlpha=.07+.46*twilight+.47*day;
    for (const [x,y,w,h] of [[17,88,83,10],[115,68,124,15],[289,96,98,12],[381,49,89,13],[464,110,42,6]]) {
      skyContext.save();
      skyContext.translate(x,y);
      skyContext.scale(w,h);
      const mist=skyContext.createRadialGradient(0,0,0,0,0,1);
      mist.addColorStop(0,name==='winter'?'#f2f3ee9c':'#f9f7f066');
      mist.addColorStop(1,'#f9f7f000');
      skyContext.fillStyle=mist;
      skyContext.fillRect(-1,-1,2,2);
      skyContext.restore();
    }
    skyContext.globalAlpha=1;
    skyMap.needsUpdate=true;
    daylightTint.value.copy(blend('#ffffff','#dab6cb','#6e82af'));
    nightFill.value.setRGB(.007,.011,.021).multiplyScalar(1 - twilight);
    sun.color.copy(blend(look.sun,'#ffad6e','#b9ceff'));
    ambient.color.copy(blend(name==='autumn'?'#edf0ec':'#e7f2ff','#aebefa','#c2d5ff'));
    ambient.groundColor.copy(blend(name==='autumn'?'#aaa68f':'#b6a48b','#bd8a7f','#8396c3'));
    lamplight.value=(1-day)*(.72+.28*(1-twilight));
    linen.emissive.setRGB(3.2,1.63,.47).multiplyScalar(lamplight.value);
    litInterior.emissive.setRGB(1.16,.47,.12).multiplyScalar(lamplight.value);
  }
  function setSeason(name) {
    const look=seasons[name];
    if(!look) return;
    season = name;
    lightGarden();
    winterCover.value=look.snow;
    canopyOpacity.value={spring:.83,summer:1,autumn:.12,winter:.08}[name];
    terraceAfternoon.value=name==='summer';
    seasonalLitter.value={spring:.19,summer:.08,autumn:.94,winter:.85}[name];
    dryHerbs.color.set({spring:'#b7c091',summer:'#b5be8d',autumn:'#d4c6a9',winter:'#b2a591'}[name]);
    deckMoisture.value={summer:0,spring:.13,autumn:.80,winter:.56}[name];
    gazeboDaylight.value={summer:.36,spring:.29,autumn:.25,winter:.16}[name];
    const reflectionStrength={summer:1,spring:.88,autumn:.73,winter:.56}[name];
    windowGlass.envMapIntensity=2.08*reflectionStrength;
    facadeGlass.envMapIntensity=windowGlass.envMapIntensity;
    doorPane.envMapIntensity=2.28*reflectionStrength;
    scene.environmentIntensity = {summer:.54,spring:.53,autumn:.61,winter:.48}[name];
    sun.intensity=look.light*{summer:.962,spring:.81,autumn:.40,winter:.38}[name];
    sun.position.set(name==='summer'?-3.3:-6.5,name==='summer'?12:name==='winter'?6.8:9.5,
      name==='summer'?-.35:-1.4);
    ambient.intensity={summer:.69,spring:.81,autumn:1.04,winter:1.12}[name];
    canopySkyFill.value={summer:.54,spring:.67,autumn:.85,winter:.85}[name];
    stairScreen.color.set({summer:'#496860',spring:'#526e65',autumn:'#6b8793',winter:'#536b68'}[name]);
    lawn.color.set(name==='winter'?'#babcb1':name==='autumn'?'#c5bf9f':'#bdc79d');
    leaf.color.set('#d7dfc6');
    petal.color.set(name==='autumn'?'#edc3a6':'#ffffff');
    const shade = {
      grass: look.grass, ivy: look.ivy, trees: look.leaves,
      perennial: name==='autumn'?'#89935b':'#839b66',
      herbs: name==='autumn'?'#b9a374':'#a0ae83',
    };
    for(const [group, color] of Object.entries(shade)) {
      for(const mesh of seasonal.get(group) ?? []) {
        if (mesh.material === leaf) mesh.material = leaf.clone();
        if (mesh.material === ivyLeaf) mesh.material.color.set(color).lerp(white,.22);
        else if (mesh.material.side === T.DoubleSide) mesh.material.color.set(color);
      }
    }
    if(name==='autumn' && !exposedTwigs) {
      exposedTwigs=makeAutumnTwigs();
      exposedTwigs.layers.set(woodlandLayer);
      exposedTwigs.material = fadeMaterial(exposedTwigs.material, woodlandOpacity);
      registerMesh(exposedTwigs);
      scene.add(exposedTwigs);
    }
    if(exposedTwigs) exposedTwigs.visible=name==='autumn';
    rackOpen=name==='autumn';
    fill(rackGroup,Number(rackOpen));
    fill('trees',name==='winter'?0:name==='autumn'?.14:look.foliage);
    fill('coppiceLeaves',{summer:1,spring:.81,autumn:.072,winter:0}[name]);
    coppiceLeaves.color.set({summer:'#bac9a1',spring:'#cfdbaf',autumn:'#c7acfa',winter:'#b1a99d'}[name]);
    fill('backCrown',{summer:1,spring:.81,autumn:.29,winter:0}[name]);
    backCrown.color.set({summer:'#a3b8a5',spring:'#bbd2b6',autumn:'#a3a4ed',winter:'#a4a8b7'}[name]);
    fill('distantCrown',name==='winter'?0:name==='autumn'?.020:look.foliage);
    fill('evergreenCrown',name==='winter'?.83:name==='autumn'?.28:1);
    fill('landingEvergreen',name==='winter'?.79:name==='autumn'?.89:1);
    fill('landingLeaves',name==='autumn'?.07:look.foliage);
    fill('vergeEvergreen',{summer:1,spring:.97,autumn:.89,winter:.76}[name]);
    fill('vergeBrush',{summer:1,spring:.81,autumn:.49,winter:.15}[name]);
    fill('vergeGrass',{summer:1,spring:.87,autumn:.73,winter:.42}[name]);
    fill('landingEdge',{summer:1,spring:.93,autumn:.83,winter:.56}[name]);
    fill('landingLitter',{summer:.24,spring:.18,autumn:1,winter:.73}[name]);
    evergreenGrowth.color.set(name==='autumn'?'#9e9989':'#aabb8f');
    oldGrowth.color.set(name==='autumn'?'#d7bd93':name==='spring'?'#e4efcd':'#dce4bc');
    vergeBlades.color.set({spring:'#d3e2be',summer:'#d3d9b8',autumn:'#ccbb96',winter:'#aaa99c'}[name]);
    runnerMaterial.color.set({spring:'#dbe9c7',summer:'#c3cfb6',autumn:'#d4d7cf',winter:'#bcc8bf'}[name]);
    const cohorts={spring:4,summer:4,autumn:3,winter:2}[name];
    for(const {geometry,ends} of runnerMeshes) geometry.setDrawRange(0,ends[cohorts]);
    fill('livingBank',name==='winter'?.50:name==='autumn'?.76:1);
    fill('upperUnderstory',name==='winter'?.16:name==='autumn'?.27:.84);
    fill('ivy',name==='winter'?.51:name==='autumn'?.63:1);
    fill('lawnLitter',{summer:0,spring:.09,autumn:1,winter:.54}[name]);
    fill('bowlLitter',{summer:.56,spring:.48,autumn:1,winter:.63}[name]);
    fill('forestDuff',{summer:.56,spring:.48,autumn:1,winter:.63}[name]);
    fill('lawnRim',{summer:1,spring:.83,autumn:.72,winter:.32}[name]);
    fill('rimLitter',{summer:0,spring:.13,autumn:1,winter:.57}[name]);
    fill('bankLeafLitter',{summer:0,spring:0,autumn:1,winter:.38}[name]);
    fill('trappedLeaves',{summer:0,spring:.06,autumn:1,winter:.46}[name]);
    fill('balconyPlants',name==='winter'?.22:name==='autumn'?.58:1);
    fill('brambles',name==='winter'?.08:name==='autumn'?.19:1);
    fill('broadleafCrown',name==='winter'?0:name==='autumn'?.025:look.foliage);
    fill('crops',name==='summer'?1:0);
    fill('fallenLeaves',name==='autumn'?1:name==='winter'?.72:.08);
    fill('stairDuff',{summer:.16,spring:.19,autumn:1,winter:.66}[name]);
    fill('stairGroundcover',{summer:1,spring:.89,autumn:.77,winter:.31}[name]);
    fill('slopeLeaves',name==='autumn'?1:name==='winter'?.71:.17);
    fill('slopeDrifts',{summer:0,spring:.06,autumn:1,winter:.51}[name]);
    fill('stairEdgeLeaves',name==='autumn'||name==='winter'?0:.17);
    fill('treadDrifts',name==='autumn'?1:name==='winter'?.48:0);
    fill('treadDriftContact',Number(name==='autumn'));
    fill('bedMargins',name==='winter'?.35:1);
    fill('bedLitter',name==='autumn'?1:.78);
    fill('upperLitter',name==='autumn'?1:name==='winter'?.78:.38);
    fill('deckLitter',name==='autumn'?.75:.22);
    cloches.visible=name!=='summer';
    openBeds.visible=!cloches.visible;
    fill('fleeceClips',cloches.visible?1:0);
    fill('hoops',cloches.visible?1:0);
    fill('upperTools',cloches.visible?1:0);
    fill('perennial',name==='winter'?.27:1);
    fill('marginPerennial',name==='winter'?.33:name==='autumn'?.87:1);
    fill('grass',name==='winter'?.35:1);
    fill('herbs',name==='winter'?.35:1);
    fill('roses',look.bloom);
    fill('citrusBlossoms',name==='spring'||name==='summer'?1:0);
    fill('citrusFruit',name==='winter'?0:1);
    fill('roseFoliage',name==='winter'?.12:name==='autumn'?.63:1);
    plantOpacity.value={summer:1,spring:.84,autumn:.60,winter:.14}[name];
    fill('terraceBlooms',look.bloom);
    fill('roseCalyces',name==='winter'?.15:name==='autumn'?.62:1);
    fill('terraceVines',name==='winter'?0:name==='autumn'?.36:name==='spring'?.64:1);
    roseLeaf.color.set(name==='autumn'?'#b8aa85':'#dddacf');
    fill('herbFlowers',look.bloom);
    fill('lavender',name==='winter'?.83:1);
    fill('lavenderFlowers',{summer:1,spring:.28,autumn:.06,winter:0}[name]);
    fill('peppermint',{summer:1,spring:.72,autumn:.46,winter:0}[name]);
    mintLeaf.color.set(name==='autumn'?'#777f54':'#739752');
    detailedPlants.visible = name !== 'winter';
    plantFinish.color.set(name==='autumn'?'#9e9b71':'#f3f5e9');
    for(const node of canopyLeaves) {
      node.visible = name !== 'winter' && name !== 'autumn';
      if(node.visible) node.material.color.set(name==='spring'?'#e1ead1':'#ebefe3');
    }
  }

  function walk(position,yaw,forward,strafe,distance) {
    const dx=Math.sin(yaw)*forward+Math.cos(yaw)*strafe;
    const dz=-Math.cos(yaw)*forward+Math.sin(yaw)*strafe;
    function valid(x,z) {
      if(z<-.12-1.42 || z>site.depth-.14 || x<.19 || x>site.width-.25) return false;
      if(z<2.22) {
        if (x<=stepLeft+.07 || x>=right-.16) return false;
        if (z>bedFront-.10 && x>stepRight-.03 && x<bedEnd+.03) return false;
        if (Math.hypot(x-duckX,z-duckZ)<.16) return false;
        if(rackOpen && Math.hypot(x-rackCenter[0],z-rackCenter[1])<.46) return false;
        return Math.hypot(x-tableX,z-tableZ)>.55 &&
          chairs.every(([chairX,chairZ])=>Math.hypot(x-chairX,z-chairZ)>.42);
      }
      if(Math.abs(z-troughZ)<.21 && x>10.94 && x<14.04) return false;
      if(z<2.99) return x>stepLeft+.09&&x<stepRight-.09 || (z>2.51 && x>10.9);
      if(inLawnBed(x,z,.035)) return false;
      const chestDX=x-chestX, chestDZ=z-chestZ;
      if(Math.abs(chestDX*chestCos-chestDZ*chestSin)<chestWidth/2+.065 &&
        Math.abs(chestDX*chestSin+chestDZ*chestCos)<chestDepth/2+.085) return false;
      if(cloches.visible && (Math.hypot(x-coilX,z-coilZ)<.32 || Math.hypot(x-16.07,z-8.50)<.27)) return false;
      if(x>9.70 && x<15.39 && Math.abs(z-fenceZ(x))<.055 && Math.hypot(x-workX,z-workZ)>.32) return false;
      if(z>7.5 && (Math.hypot(x-workX,z-workZ)<.30 || upperBeds.some(([cx,cz,w,d])=>Math.abs(x-cx)<w*.5+.09&&Math.abs(z-cz+(x-cx)*Math.tan(bedYaw))<d*.5+.09))) return false;
      if(z>4.43&&z<7.38 && !(x>site.stair.left+.11&&x<site.stair.right-.11)) return false;
      return true;
    }
    const length=Math.hypot(dx,dz)||1;
    const x=position.x+dx*distance/length, z=position.z+dz*distance/length;
    if(valid(x,position.z)) position.x=x;
    if(valid(position.x,z)) position.z=z;
    position.y=height(position.x,position.z)+eyeHeight;
  }

  const viewpoints = Object.fromEntries(Object.entries(viewStations).map(([name, [[x,z], aim, wide, narrow]]) =>
    [name, [[x,height(x,z)+eyeHeight,z], aim, wide, narrow]]
  ));
  setSeason('summer');
  for (const finish of [oldGrowth,evergreenGrowth]) animateInWind(finish, `
    vec3 anchor=instanceMatrix[3].xyz;
    float phase=windTime*1.52+dot(anchor.xz,vec2(.51,.28));
    float flex=windStrength*(.012+.036*smoothstep(-1.,4.8,anchor.y));
    vec3 bend=vec3(flex*(.84+sin(phase)),.19*flex*sin(3.75*phase),.62*flex*cos(phase));
    transformed+=bend*mat3(instanceMatrix)/max(dot(instanceMatrix[0].xyz,instanceMatrix[0].xyz),.02);`);
  for(const finish of [grassBlade,lawnShoot]) animateInWind(finish, `
    float reach=position.y*position.y;
    float phase=windTime*4.2+dot(instanceMatrix[3].xz,vec2(.82,.51));
    transformed.x+=1.55*reach*windStrength*(.35+.65*sin(phase));
    transformed.z+=.62*reach*windStrength*cos(phase);`);
  animateInWind(ivyLeaf, `
    float phase=windTime*3.1+dot(instanceMatrix[3].xz,vec2(1.7,.75));
    transformed.y+=.16*windStrength*sin(phase)*position.z*position.z;`);
  const windTargets = [[7.4,.15,3.0],[13.2,1.3,5.6],[17.6,2.6,8.9],[8.5,2.8,9.1],[9.4,.95,1.5]]
    .map(position => new T.Vector3(...position));
  const windPoint = new T.Vector3();
  const visitors = gardenLife(T, scene, height);
  function updateWind(camera, time, force, active, overhead, windDelay) {
    const visible = active && (overhead || windTargets.some(target => {
      if (camera.position.distanceToSquared(target) > 120) return false;
      windPoint.copy(target).project(camera);
      return Math.abs(windPoint.z) < 1 && Math.abs(windPoint.x) < 1.45 && Math.abs(windPoint.y) < 1.55;
    }));
    windTime.value = time;
    windStrength.value = visible ? force : 0;
    if (active) skyDome.rotation.y = time * .0028;
    const wildlifeActive = active && (twilight > .5 || season === 'winter' || season === 'autumn');
    const delay = visitors(camera, time, season, force, wildlifeActive, overhead);
    return Math.min(delay, visible ? windDelay : Infinity);
  }
  const overview = gardenFraming;
  const woodlandMaterials = new Map();
  function woodlandFinish(material) {
    if (!woodlandMaterials.has(material)) {
      woodlandPrograms.add(woodlandProgram(material));
      const faded = fadeMaterial(material, woodlandOpacity);
      faded.color = material.color;
      woodlandMaterials.set(material, faded);
    }
    return woodlandMaterials.get(material);
  }
  scene.traverse(node => {
    if (!node.isMesh || node.layers.mask !== (1 << woodlandLayer)) return;
    node.material = Array.isArray(node.material) ? node.material.map(woodlandFinish) : woodlandFinish(node.material);
  });
  scene.traverse(registerMesh);

  function setOverview(camera, enabled, amount = enabled ? 0 : 1) {
    camera.layers.set(0);
    if (amount > 0) camera.layers.enable(woodlandLayer);
    woodlandOpacity.value = amount;
    scene.fog.density = T.MathUtils.lerp(.010, .020, amount);
  }

  function releaseResources() {
    generation++;
    // Keep the built graph and its season. Only the garden owns these buffers,
    // material programs, images and shader-only maps. The renderer is shared.
    for (const mesh of meshes) if (mesh.isInstancedMesh) mesh.dispose();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    sun.shadow.dispose();
    sun.shadow.map = sun.shadow.mapPass = null;

    // Drop decoded full-size images. Reopen on the small atlas tiles and
    // progressively refine again, including any interrupted or failed loads.
    for (const detail of details) {
      detail.image = null;
      detail.map.image = detail.preview;
      detail.map.needsUpdate = true;
    }
    detailQueue = details.slice();
  }

  async function prepareView(renderer, camera, entryIsCurrent, onProgress) {
    const revision = generation;
    const isCurrent = () => revision === generation && entryIsCurrent();
    camera.layers.enable(woodlandLayer);
    camera.far = far;
    camera.fov = 90;
    camera.aspect = 1.4;
    camera.position.fromArray(overview.landscape.eye);
    camera.lookAt(...overview.landscape.target);
    camera.updateProjectionMatrix();
    if (!await prepareGraphics(T, renderer, scene, camera, meshes, assetTextures, isCurrent, onProgress)) return false;
    // Include the woodland buffers and shadow passes before showing the garden.
    renderer.setScissor(0, 0, 1, 1);
    renderer.setScissorTest(true);
    try {
      renderer.shadowMap.needsUpdate = true;
      renderer.render(scene, camera);
    } finally {
      renderer.setScissorTest(false);
      renderer.shadowMap.needsUpdate = true;
    }
    return true;
  }
  return { scene, far, setSeason, setTime, walk, viewpoints, overview, setOverview, prepareView, updateWind,
    hasPendingTextures, refineTexture, releaseResources };
}
