// Minimal column-major mat4 helpers and WebGL plumbing for the paper sky.
export const mat4 = {
  perspective(fovy, aspect, near, far) {
    const f = 1/Math.tan(fovy/2), nf = 1/(near-far);
    return new Float32Array([f/aspect,0,0,0, 0,f,0,0, 0,0,(far+near)*nf,-1, 0,0,2*far*near*nf,0]);
  },
  lookAt(eye, target, up=[0,1,0]) {
    let z = eye.map((v,i)=>v-target[i]); const zl = Math.hypot(...z); z = z.map(v=>v/zl);
    let x = [up[1]*z[2]-up[2]*z[1], up[2]*z[0]-up[0]*z[2], up[0]*z[1]-up[1]*z[0]]; const xl = Math.hypot(...x); x = x.map(v=>v/xl);
    const y = [z[1]*x[2]-z[2]*x[1], z[2]*x[0]-z[0]*x[2], z[0]*x[1]-z[1]*x[0]];
    const d = v => -(v[0]*eye[0]+v[1]*eye[1]+v[2]*eye[2]);
    return new Float32Array([x[0],y[0],z[0],0, x[1],y[1],z[1],0, x[2],y[2],z[2],0, d(x),d(y),d(z),1]);
  },
  multiply(a, b) {
    const o = new Float32Array(16);
    for (let c=0;c<4;c++) for (let r=0;r<4;r++) {
      let s = 0; for (let k=0;k<4;k++) s += a[k*4+r]*b[c*4+k]; o[c*4+r] = s;
    }
    return o;
  },
  // Translate * RotY(yaw) * RotX(pitch) * RotZ(roll) * Scale
  compose([x,y,z], yaw, pitch, roll, s=1) {
    const cy=Math.cos(yaw), sy=Math.sin(yaw), cp=Math.cos(pitch), sp=Math.sin(pitch), cr=Math.cos(roll), sr=Math.sin(roll);
    const X = [cy*cr+sy*sp*sr, cp*sr, -sy*cr+cy*sp*sr];
    const Y = [-cy*sr+sy*sp*cr, cp*cr, sy*sr+cy*sp*cr];
    const Z = [sy*cp, -sp, cy*cp];
    return new Float32Array([X[0]*s,X[1]*s,X[2]*s,0, Y[0]*s,Y[1]*s,Y[2]*s,0, Z[0]*s,Z[1]*s,Z[2]*s,0, x,y,z,1]);
  },
  apply(m, [x,y,z], w=1) {
    return [0,1,2,3].map(r => m[r]*x + m[4+r]*y + m[8+r]*z + m[12+r]*w);
  }
};

export const hex = (h, a=0) => [parseInt(h.slice(1,3),16)/255, parseInt(h.slice(3,5),16)/255, parseInt(h.slice(5,7),16)/255, a];

export function program(gl, vs, fs) {
  const make = (type, src) => {
    const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s);
    if (!gl.getShaderParameter(s, gl.COMPILE_STATUS) && !gl.isContextLost()) throw new Error(gl.getShaderInfoLog(s));
    return s;
  };
  const p = gl.createProgram();
  gl.attachShader(p, make(gl.VERTEX_SHADER, vs)); gl.attachShader(p, make(gl.FRAGMENT_SHADER, fs)); gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS) && !gl.isContextLost()) throw new Error(gl.getProgramInfoLog(p));
  const loc = {};
  const attribs = gl.getProgramParameter(p, gl.ACTIVE_ATTRIBUTES), uniforms = gl.getProgramParameter(p, gl.ACTIVE_UNIFORMS);
  for (let i=0;i<attribs;i++) { const n = gl.getActiveAttrib(p,i).name; loc[n] = gl.getAttribLocation(p,n); }
  for (let i=0;i<uniforms;i++) { const n = gl.getActiveUniform(p,i).name; loc[n] = gl.getUniformLocation(p,n); }
  return {p, loc};
}

// Interleaved mesh buffer: position(3) normal(3) color(4: rgb + emissive)
export const STRIDE = 10;
export function meshBuffer(gl, data, mode) {
  const buffer = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
  gl.bufferData(gl.ARRAY_BUFFER, data instanceof Float32Array ? data : new Float32Array(data), gl.STATIC_DRAW);
  return {buffer, count: data.length/STRIDE, mode: mode ?? gl.TRIANGLES};
}
