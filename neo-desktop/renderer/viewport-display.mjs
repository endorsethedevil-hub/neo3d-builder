import * as THREE from 'three';

function hasNormalMap(material) {
  return Boolean(material?.normalMap || material?.clearcoatNormalMap);
}

function keepTextureAlpha(shader) {
  shader.fragmentShader = shader.fragmentShader.replace('#include <map_fragment>',
    THREE.ShaderChunk.map_fragment.replace('diffuseColor *= sampledDiffuseColor;',
      'diffuseColor.a *= sampledDiffuseColor.a;'));
}

function clayMaterial(original, normal) {
  const keepAlpha = original.transparent || original.alphaTest > 0;
  const parameters = {
    color:0xb8bec6, roughness:0.76, metalness:0, side:original.side,
    transparent:original.transparent, opacity:original.opacity, alphaTest:original.alphaTest,
    depthWrite:original.depthWrite, alphaMap:original.alphaMap ?? null,
    map:keepAlpha ? original.map ?? null : null,
    normalMap:normal ? original.normalMap ?? null : null,
    normalMapType:original.normalMapType ?? THREE.TangentSpaceNormalMap,
    normalScale:original.normalScale ?? new THREE.Vector2(1,1)
  };
  const coat = normal ? original.clearcoatNormalMap : null;
  const material = coat ? new THREE.MeshPhysicalMaterial({
    ...parameters, clearcoat:original.clearcoat, clearcoatRoughness:original.clearcoatRoughness,
    clearcoatNormalMap:coat, clearcoatNormalScale:original.clearcoatNormalScale
  }) : new THREE.MeshStandardMaterial(parameters);
  if (material.map) material.onBeforeCompile = keepTextureAlpha;
  return material;
}

function wireOverlay(mesh,material) {
  let overlay;
  if (mesh.isSkinnedMesh) {
    overlay = new THREE.SkinnedMesh(mesh.geometry,material);
    overlay.bindMode = mesh.bindMode;
    overlay.bind(mesh.skeleton,mesh.bindMatrix);
  } else if (mesh.isInstancedMesh) {
    overlay = new THREE.InstancedMesh(mesh.geometry,material,mesh.count);
    overlay.instanceMatrix = mesh.instanceMatrix;
  } else {
    overlay = new THREE.Mesh(mesh.geometry,material);
  }
  if (mesh.morphTargetInfluences) overlay.morphTargetInfluences = mesh.morphTargetInfluences;
  overlay.frustumCulled = mesh.frustumCulled;
  overlay.renderOrder = mesh.renderOrder + 1;
  overlay.userData.isWireOverlay = true;
  mesh.add(overlay);
  return overlay;
}

export function createViewportDisplay() {
  const mode = { shaded:true, normal:true, wire:false };
  const buttons = {
    shaded:document.getElementById('btn-shaded'),
    normal:document.getElementById('btn-normal-map'),
    wire:document.getElementById('btn-wire')
  };
  const status = document.getElementById('neo-normal-status');
  const tracked = [];
  const variants = new Map();
  let normalsAvailable = false;
  const wire = new THREE.MeshBasicMaterial({
    color:0xa8b5c3,wireframe:true,transparent:true,opacity:0.48,
    depthTest:true,depthWrite:false,toneMapped:false
  });
  // Put the edges just in front of their surface without drawing through the model.
  wire.onBeforeCompile = shader => {
    shader.vertexShader = shader.vertexShader.replace('#include <project_vertex>',
      '#include <project_vertex>\n gl_Position.z -= 0.00006 * gl_Position.w;');
  };

  function variant(original) {
    if (mode.shaded && (mode.normal || !hasNormalMap(original))) return original;
    const key = mode.shaded ? 'shaded' : mode.normal ? 'clay-normal' : 'clay';
    let cached = variants.get(original);
    if (!cached) variants.set(original,cached = new Map());
    if (!cached.has(key)) {
      let material;
      if (mode.shaded) {
        material = original.clone();
        if (material.normalMap) material.normalMap = null;
        if (material.clearcoatNormalMap) material.clearcoatNormalMap = null;
      } else {
        material = clayMaterial(original,mode.normal);
      }
      cached.set(key,material);
    }
    return cached.get(key);
  }

  function apply() {
    for (const {mesh,original,overlay} of tracked) {
      mesh.material = Array.isArray(original) ? original.map(variant) : variant(original);
      overlay.visible = mode.wire;
    }
    for (const [key,button] of Object.entries(buttons)) {
      button.classList.toggle('on',mode[key]);
      button.setAttribute('aria-pressed',String(mode[key]));
    }
    status.hidden = !tracked.length || !mode.normal || normalsAvailable;
  }
  for (const [key,button] of Object.entries(buttons)) button.addEventListener('click',() => {
    mode[key] = !mode[key];
    apply();
  });
  apply();

  return {
    track(meshes) {
      for (const mesh of meshes) {
        const original = mesh.material;
        if (!original) continue;
        normalsAvailable ||= (Array.isArray(original) ? original : [original]).some(hasNormalMap);
        tracked.push({mesh,original,overlay:wireOverlay(mesh,wire)});
      }
      apply();
    },
    clear() {
      for (const {mesh,original,overlay} of tracked) {
        mesh.material = original;
        overlay.removeFromParent();
      }
      for (const cached of variants.values()) for (const material of cached.values()) material.dispose();
      tracked.length = 0;
      variants.clear();
      normalsAvailable = false;
      apply();
    }
  };
}
