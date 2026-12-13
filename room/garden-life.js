// One small stream of triangles for the whole garden. Everything is in
// metres, so a nearby butterfly and a bird over the lawn keep their scale.
export function gardenLife(T, scene, height) {
  const { sin, cos, PI } = Math;
  const tau = 2 * PI;
  const geometry = new T.BufferGeometry();
  const positions = new T.BufferAttribute(new Float32Array(512 * 9), 3).setUsage(35048);
  const colors = new T.BufferAttribute(new Float32Array(positions.array.length), 3).setUsage(35048);
  geometry.setAttribute('position', positions);
  geometry.setAttribute('color', colors);
  // During prepareView, draw one degenerate triangle into the one-pixel
  // scissor. This primes the buffers and driver pipeline before the flyby.
  geometry.setDrawRange(0, 3);
  const wildlife = new T.Mesh(geometry, new T.MeshStandardMaterial({
    side: T.DoubleSide, vertexColors: true, flatShading: true, roughness: .88,
  }));
  wildlife.name = 'Garden visitors';
  wildlife.frustumCulled = false;
  scene.add(wildlife);

  const body = new T.Object3D();
  const center = body.position, aim = new T.Vector3(), point = new T.Vector3();
  const ink = new T.Color('#1e2631'), feathers = new T.Color('#384a60');
  const russet = new T.Color('#aa6047'), ivory = new T.Color('#fff1cf');
  const amber = new T.Color('#f3972f'), ochre = new T.Color('#c67d31');
  let count, origin, next;
  function vertex(color, v) {
    point.fromArray(v).applyMatrix4(body.matrix).toArray(positions.array, count * 3);
    color.toArray(colors.array, count * 3);
    count++;
  }
  function face(color, a, b, c) {
    vertex(color, a);
    vertex(color, b);
    vertex(color, c);
  }
  function quad(color, a, b, c, d) {
    face(color, a, b, c);
    face(color, a, c, d);
  }
  function visible(camera, margin) {
    point.copy(center).project(camera);
    return Math.abs(point.x) < margin && Math.abs(point.y) < margin && Math.abs(point.z) < 1;
  }

  const underside = new T.Color('#d7c6a9'), primaries = new T.Color('#283343');
  const outline = [
    // Length, height of centre, width and depth at each cross section.
    [-.078,.003,.006,.003], [-.043,.004,.014,.011], [-.018,.003,.023,.019],
    [.014,.002,.025,.023], [.036,.003,.020,.019], [.051,.011,.018,.018],
    [.063,.010,.014,.014], [.070,.009,.009,.006], [.084,.009,.0001,.0001],
  ].map(([z,y,r,h]) => Array.from({ length: 10 }, (_,i) =>
    [r*sin(tau*i/10),y+h*cos(tau*i/10),z]));
  function plumage() {
    for (let i=1; i<outline.length; i++) {
      const row = outline[i], prev = outline[i-1];
      for (let j=0; j<row.length; j++) {
        const k = (j+1) % row.length;
        const below = j>2 && j<7;
        const pigment = i===8 ? ink : below ? (i>4 ? russet : i<3 ? underside : ivory)
          : (i>4 || j===2 || j===7) ? ink : feathers;
        quad(pigment, prev[j], prev[k], row[k], row[j]);
      }
    }
  }

  // The wrist leads the outer primaries on the downstroke. Between short
  // bursts of wing beats the bird banks and glides with a forked tail.
  function swallow(t, bank) {
    body.lookAt(aim);
    body.rotateZ(bank);
    body.updateMatrix();
    const flap = tau * (5.8 * t + .12 * sin(7 * t));
    const flapping = T.MathUtils.smoothstep(sin(4.5 * t) + .32 * sin(9.2 * t), -.4, .45);
    const pitch = .13 + .83 * flapping * sin(flap);
    const tips = .02 + flapping * (.92 * sin(flap - .74) - .15);
    plumage();
    for (const side of [-1, 1]) {
      const root = [0,.003,-.054], fan = [side*.024,.004,-.074];
      const tip = [side*(.041+.01*sin(t*4)),.009,-.15];
      const barb = [side*.022,.006,-.107];
      quad(ink, root, fan, barb, [0,.002,-.09]);
      face(primaries, fan, tip, barb);

      const x = .022 + .075*cos(pitch), y = .008 + .075*sin(pitch);
      const wrist = [side*x,y,.043], elbow = [side*x*.89,y*.87,-.022];
      const shoulder = [side*.014,.007,.024], hip = [side*.012,.006,-.035];
      const ridge = [side*(x*.57+.007),.012+.52*y,.037];
      const edge = [side*(x*.57+.007),.002+.51*y,-.035];
      quad(feathers, shoulder, ridge, edge, hip);
      quad(primaries, ridge, wrist, elbow, edge);

      const dx = .115*cos(tips), dy = .115*sin(tips);
      let leading = wrist, trailing = elbow;
      for (let j=1; j<=6; j++) {
        const u = j/6, v = u*u;
        const curl = .007*sin(PI*u);
        const front = [side*(x+dx*u),y+dy*u+curl,.043-.032*u-.078*v];
        const rear = [side*(x*(.89+.11*u)+dx*u),y*(.87+.13*u)+dy*u+curl,-.022-.045*v];
        quad(j<4 ? feathers : primaries, leading, front, rear, trailing);
        if (j<6) face(ink, rear, trailing, [rear[0],rear[1],rear[2]-.008]);
        leading = front;
        trailing = rear;
      }
    }
  }
  function arc(out, u, lap, follower) {
    const reverse = lap % 2;
    const x = reverse ? -7 + 34*u : 27 - 34*u;
    const y = 1.52 + 39*(u-.5)**2 + .24*sin(tau*u + lap) + .34*follower;
    const z = 3.95 + .72*sin(tau*u + .77*lap) - .36*sin(2*tau*u) + .46*follower;
    out.set(x, y, z);
  }
  function fly(camera, time) {
    const lap = Math.floor(time / 19);
    const elapsed = time % 19;
    for (let i = 0; i < (lap % 3 ? 1 : 2); i++) {
      const progress = (elapsed - .32 - .54*i) / 5.2;
      if (progress < 0 || progress > 1) continue;
      arc(center, progress, lap, i);
      if (!visible(camera, 1.34)) continue;
      arc(aim, progress + .001, lap, i);
      swallow(elapsed + i*.54, .46 * sin(progress*tau*2 + .65*lap) * (lap%2 ? 1 : -1));
      next = 30;
    }
    // Sample the approach well before it can enter the camera. A flight
    // between visits never keeps the full scene drawing continuously.
    next = Math.min(next, elapsed < 6.1 ? 135 : (19 - elapsed) * 1000);
  }

  function butterfly(t, pigment) {
    body.rotation.set(.16 * sin(2*t), .9 * cos(t*1.35) + t, .19 * sin(3*t));
    body.updateMatrix();
    const angle = .53 + .85 * sin(t*37 + sin(2.2*t)*2);
    const x = .044 * cos(angle), y = .044 * sin(angle);
    for (const s of [-1,1]) {
      const root = [0,0,.006], tail = [0,0,-.017], tip = [s*x,y,.026];
      const mid = [s*x*.89,y*.95,-.004], end = [s*x*.57,y*.64,-.024];
      const edge = [s*x*.86,y*.86,.022];
      face(ink, edge, tip, mid);
      face(pigment, root, edge, mid);
      face(pigment, root, mid, end);
      face(pigment, root, end, tail);
    }
  }
  const beds = [[8.9,1.15,2.88], [12.4,1.03,4.07], [14.2,2.64,8.52]];
  function flutter(camera, time) {
    for (const [i, [x,y,z]] of beds.entries()) {
      const t = time + i*5.7;
      const phase = t % 15;
      const travel = T.MathUtils.smoothstep(Math.min(phase, 7-phase), 0, 1.55);
      center.set(x+.81*sin(1.35*t)*travel, y-.31+travel*(.43+.21*sin(2.67*t)+.06*sin(8*t)),
        z+.40*travel*cos(1.1*t));
      if (!visible(camera, 1.38) || center.distanceToSquared(camera.position) > 54) continue;
      if (phase < 7) {
        butterfly(t, i===1 ? amber : ivory);
        next = Math.min(next, 37);
      } else next = Math.min(next, (15-phase)*1000);
    }
  }

  // Leaves follow separate spirals down to the actual slope, flattening
  // before they settle. The ground litter takes over below the grass.
  function leaves(camera, time, force) {
    for (let i=0; i<10; i++) {
      const t = (time + 1.37*i) % 17;
      if (t > 7) {
        next = Math.min(next, (17-t)*1000);
        continue;
      }
      const a = i * 2.4 + t*3.1;
      const x = 3 + (i*3.6)%12.7 + .25*t + .42*cos(a) + .8*force;
      const z = 7.9 + 1.65*sin(i*1.7) - .42*t + .32*sin(a);
      const lift = 5.1 - .805*t + .13*sin(a);
      center.set(x, height(x,z) + lift, z);
      if (lift < -.05 || !visible(camera, 1.2)) continue;
      body.rotation.set(.87*sin(a), t*2.9, .92*cos(a*1.24));
      body.updateMatrix();
      const tip = [0,0,.06], stem = [0,0,-.06];
      face(i%2 ? russet : ochre, tip, stem, [-.034,.009,0]);
      face(ochre, tip, [.03,.015,.006], stem);
      next = Math.min(next, 54);
    }
    next = Math.min(next, 480);
  }
  function flurry(camera, time, force) {
    // A little loose snow lifted from the canopy in a gust.
    if (!force) return;
    for (let i=0; i<70; i++) {
      const t = (time + 1.21*i) % 7;
      const x = 4+(3.689*i)%13+.69*sin(2*t+i)+1.55*force;
      const z = 2.8+(i*4.354)%5.7+.35*cos(3*t+i);
      const above = 5.2-.84*t;
      if (above <= 0) continue;
      center.set(x, height(x,z)+above, z);
      if (!visible(camera, 1.12)) continue;
      body.quaternion.copy(camera.quaternion);
      body.rotateZ(i+t);
      body.updateMatrix();
      const r = (.008+.004*sin(i))*Math.sqrt(force)*Math.min(1,t,above*4);
      face(ivory, [-r,0,0], [r,0,0], [0,1.56*r,0]);
      next = Math.min(next, 61);
    }
  }
  return function update(camera, time, season, force, active, overhead) {
    count = 0;
    next = Infinity;
    if (active) {
      origin ??= time;
      const elapsed = time - origin;
      if (season === 'spring' || season === 'summer') {
        fly(camera, elapsed);
        if (!overhead) flutter(camera, elapsed);
      }
      if (season === 'autumn') leaves(camera, elapsed, force);
      if (season === 'winter') flurry(camera, elapsed, force);
    } else origin = undefined;
    wildlife.visible = count > 0;
    if (count) {
      geometry.setDrawRange(0, count);
      positions.needsUpdate = colors.needsUpdate = true;
    }
    return next;
  };
}
