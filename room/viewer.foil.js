const foilMaterials = new Set(['tour-poster', 'Zelda foil / front']);
const configured = new WeakSet();

export function applyHolofoil(material, { paperBack = false } = {}) {
  const name = material.name.replace(/ · room contact$/, '');
  if (!material.isMeshStandardMaterial || !foilMaterials.has(name) || configured.has(material)) return;
  configured.add(material);
  if (material.isMeshPhysicalMaterial) material.iridescence = 0;
  const previousCompile = material.onBeforeCompile;
  const previousKey = material.customProgramCacheKey();
  material.onBeforeCompile = function(shader, renderer) {
    previousCompile.call(this, shader, renderer);
    shader.fragmentShader = shader.fragmentShader.replace('#include <lights_fragment_end>', `
#include <lights_fragment_end>
vec3 foilLight = vec3(0.0);
IncidentLight foilIncident;
#if NUM_DIR_LIGHTS > 0
  for (int foilIndex = 0; foilIndex < NUM_DIR_LIGHTS; foilIndex++) {
    getDirectionalLightInfo(directionalLights[foilIndex], foilIncident);
    foilLight += foilIncident.direction * length(foilIncident.color) * max(0.0, dot(normal, foilIncident.direction));
  }
#endif
#if NUM_SPOT_LIGHTS > 0
  for (int foilIndex = 0; foilIndex < NUM_SPOT_LIGHTS; foilIndex++) {
    getSpotLightInfo(spotLights[foilIndex], -vViewPosition, foilIncident);
    if (foilIncident.visible) {
      foilLight += foilIncident.direction * length(foilIncident.color) * max(0.0, dot(normal, foilIncident.direction));
    }
  }
#endif
float foilInk = smoothstep(0.055, 0.52, dot(diffuseColor.rgb, vec3(0.2126, 0.7152, 0.0722)));
float foilEnergy = min(1.25, length(reflectedLight.directDiffuse));
vec3 foilHalf = normalize(normalize(vViewPosition) + normalize(foilLight + vec3(0.0001)));
float foilAngle = clamp(dot(normal, foilHalf), 0.0, 1.0);
vec3 foilSpectrum = 0.5 + 0.5 * cos(6.2831853 * (vec3(0.0, 0.33, 0.67) + (1.0 - foilAngle) * 2.4));
float foilGlint = pow(foilAngle, 8.0) * (0.22 + 0.78 * (1.0 - pow(foilAngle, 32.0)));
reflectedLight.directSpecular += foilSpectrum * foilInk * foilEnergy * foilGlint * 0.78
  ${paperBack ? '* float(gl_FrontFacing)' : ''};
`);
  };
  material.customProgramCacheKey = () => previousKey + '|holofoil-v1|' + Number(paperBack);
  material.needsUpdate = true;
}
