// First render the turning relief into a depth-tested offscreen image. Only the
// second pass draws text; it reads the projected tones on a stationary type grid.
const surfaceVertex = `#version 300 es
in vec2 position;
uniform float phase;
uniform float reverseSide;
out vec2 surfaceUV;
out vec3 cameraPoint;
out float flame;
float bump(vec2 p, vec2 center, vec2 size) {
  vec2 d = (p - center) / size;
  return exp(-dot(d,d));
}
void main() {
  surfaceUV = position + 0.5;
  vec2 p = position;
  vec2 dome = p / vec2(.26,.28);
  float z = .066 * pow(max(0.,1.-dot(dome,dome)), 1.4);
  z += .055 * bump(p,vec2(-.012,.016),vec2(.037,.109));  // nose
  z += .024 * bump(p,vec2(-.12,.059),vec2(.060,.066));   // cheeks
  z += .025 * bump(p,vec2(.13,.075),vec2(.064,.064));
  z += .012 * bump(p,vec2(-.015,.17),vec2(.075,.027));  // lips
  z -= .012 * bump(p,vec2(-.12,-.055),vec2(.055,.040));
  z -= .012 * bump(p,vec2(.104,-.022),vec2(.054,.040));
  z = mix(z, -.021, reverseSide);

  float r = length(p);
  float angle = atan(p.y,p.x+.000001);
  flame = smoothstep(.215,.46,r);
  float wave = phase - 9.*r + 3.*angle;
  float curl = flame * (.07 + .135*sin(wave) + .025*sin(2.*phase-15.*r-5.*angle));
  p = mat2(cos(curl),sin(curl),-sin(curl),cos(curl))*p;
  p *= 1. + flame*.038*sin(phase-7.*r-2.*angle);
  z += .038*flame*sin(wave-.5);

  float yaw = .43*sin(phase);
  float pitch = .115*sin(phase-.48);
  vec3 turned = vec3(cos(yaw)*p.x+sin(yaw)*z,p.y,-sin(yaw)*p.x+cos(yaw)*z);
  cameraPoint = vec3(turned.x,cos(pitch)*turned.y-sin(pitch)*turned.z,
                     sin(pitch)*turned.y+cos(pitch)*turned.z);
  // Weak perspective keeps the silhouette recognizable at the extremes.
  vec2 projected = cameraPoint.xy/(1.-.34*cameraPoint.z);
  gl_Position = vec4(2.*projected.x,-2.*projected.y,-cameraPoint.z,1.);
}`;

const surfaceFragment = `#version 300 es
precision highp float;
uniform sampler2D material;
uniform float reverseSide;
in vec2 surfaceUV;
in vec3 cameraPoint;
in float flame;
out vec4 sampleValue;
void main() {
  vec4 paint = texture(material,surfaceUV);
  if (paint.a < .48) discard;
  vec3 normal = normalize(cross(dFdx(cameraPoint),dFdy(cameraPoint)));
  if (normal.z < 0.) normal = -normal;
  float light = dot(normal,normalize(vec3(-.44,-.42,.79)));
  float tone = clamp((paint.r-.15)/.72 + .22*(light-.76),0.,1.);
  tone = mix(tone,.16+.17*paint.r,reverseSide);
  sampleValue = vec4(tone,flame,0.,1.);
}`;

const textVertex = `#version 300 es
in vec2 position;
out vec2 uv;
void main() {
  uv = position * vec2(.5,-.5) + .5;
  gl_Position = vec4(position,0.,1.);
}`;

const textFragment = `#version 300 es
precision highp float;
uniform sampler2D projected;
uniform sampler2D alphabet;
in vec2 uv;
out vec4 ink;
const vec2 grid = vec2(120.,76.);
const vec2 atlasSize = vec2(8.,4.);
vec4 readCell(vec2 p) {
  return textureLod(projected, vec2(p.x,1.-p.y), 1.8);
}
float letter(float index, vec2 local, vec2 dx, vec2 dy) {
  vec2 origin = vec2(mod(index,8.),floor(index/8.));
  return textureGrad(alphabet,(origin+local)/atlasSize,dx,dy).r;
}
void main() {
  vec2 cell = floor(uv*grid);
  vec2 center = (cell+.5)/grid;
  vec2 local = fract(uv*grid);
  vec2 dx=dFdx(uv*grid)/atlasSize, dy=dFdy(uv*grid)/atlasSize;
  vec4 paint=readCell(center);
  float opacity=paint.a;
  if(opacity<.025){ ink=vec4(0.); return; }
  float tone=clamp(paint.r/opacity,0.,1.);
  // A stable cell threshold staggers character substitutions across the grid.
  float threshold = fract(dot(cell,vec2(.7548777,.5698403)));
  float rank=floor(clamp(17.0-12.6*tone + (threshold-.5)*.8,0.,17.)+.5);
  // On incised brows, lids and ray edges, let the changing projected slope
  // select a directional stroke. Its baseline and width still belong to its cell.
  vec2 stepUV=.65/grid;
  float gx=readCell(center+vec2(stepUV.x,0.)).r-readCell(center-vec2(stepUV.x,0.)).r;
  float gy=readCell(center+vec2(0.,stepUV.y)).r-readCell(center-vec2(0.,stepUV.y)).r;
  float edge=smoothstep(.12,.52,length(vec2(gx,gy)));
  float direction=abs(gx)>2.*abs(gy)?20.:abs(gy)>2.*abs(gx)?21.:gx*gy>0.?18.:19.;
  float index = edge * .65 > threshold ? direction : rank;
  float coverage = letter(index,local,dx,dy);
  vec3 umber=vec3(.22,.10,.055), amber=vec3(.76,.42,.125), gold=vec3(.99,.80,.39);
  vec3 color=mix(mix(umber,amber,smoothstep(0.,.58,tone)),gold,smoothstep(.46,1.,tone));
  color=mix(color,color*vec3(1.04,.89,.78),clamp(paint.g/opacity,0.,1.));
  float a=opacity*coverage;
  ink=vec4(color*a,a);
}`;

function program(gl, vertex, fragment) {
  const result=gl.createProgram();
  for (const [type, source] of [[gl.VERTEX_SHADER,vertex],[gl.FRAGMENT_SHADER,fragment]]) {
    const shader=gl.createShader(type);
    gl.shaderSource(shader,source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader,gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(shader));
    gl.attachShader(result,shader);
    gl.deleteShader(shader);
  }
  gl.bindAttribLocation(result,0,'position');
  gl.linkProgram(result);
  if (!gl.getProgramParameter(result,gl.LINK_STATUS)) throw new Error(gl.getProgramInfoLog(result));
  return result;
}

function geometry(gl, vertices, indices) {
  const vao=gl.createVertexArray();
  gl.bindVertexArray(vao);
  gl.bindBuffer(gl.ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ARRAY_BUFFER,new Float32Array(vertices),gl.STATIC_DRAW);
  gl.enableVertexAttribArray(0);
  gl.vertexAttribPointer(0,2,gl.FLOAT,false,0,0);
  gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER,gl.createBuffer());
  gl.bufferData(gl.ELEMENT_ARRAY_BUFFER,new Uint16Array(indices),gl.STATIC_DRAW);
  return () => {
    gl.bindVertexArray(vao);
    gl.drawElements(gl.TRIANGLES,indices.length,gl.UNSIGNED_SHORT,0);
  };
}

function reliefMesh(gl) {
  const n=64, vertices=[], indices=[];
  for(let y=0;y<=n;y++) for(let x=0;x<=n;x++) {
    vertices.push(x/n-.5,y/n-.5);
    if(x<n && y<n) {
      const i=y*(n+1)+x;
      indices.push(i,i+1,i+n+1,i+1,i+n+2,i+n+1);
    }
  }
  return geometry(gl,vertices,indices);
}

async function load(name) {
  const image=new Image();
  image.src=new URL(name,import.meta.url);
  await image.decode();
  return image;
}

function texture(gl, image) {
  const result=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,result);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA,gl.RGBA,gl.UNSIGNED_BYTE,image);
  gl.generateMipmap(gl.TEXTURE_2D);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  return result;
}

export async function createFlameRenderer(canvas) {
  const [material,alphabet]=await Promise.all([load('surface.png'),load('glyphs.png')]);
  const gl=canvas.getContext('webgl2',{alpha:true,antialias:false,premultipliedAlpha:true});
  if (!gl) throw new Error('WebGL 2 unavailable');
  const relief=program(gl,surfaceVertex,surfaceFragment);
  const text=program(gl,textVertex,textFragment);
  const paint=texture(gl,material);
  const glyphs=texture(gl,alphabet);
  const mesh=reliefMesh(gl);
  const quad=geometry(gl,[-1,-1,1,-1,-1,1,1,1],[0,1,2,1,3,2]);
  const fieldSize=512;
  const field=gl.createTexture();
  gl.bindTexture(gl.TEXTURE_2D,field);
  gl.texImage2D(gl.TEXTURE_2D,0,gl.RGBA8,fieldSize,fieldSize,0,gl.RGBA,gl.UNSIGNED_BYTE,null);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MIN_FILTER,gl.LINEAR_MIPMAP_LINEAR);
  gl.texParameteri(gl.TEXTURE_2D,gl.TEXTURE_MAG_FILTER,gl.LINEAR);
  const target=gl.createFramebuffer();
  gl.bindFramebuffer(gl.FRAMEBUFFER,target);
  gl.framebufferTexture2D(gl.FRAMEBUFFER,gl.COLOR_ATTACHMENT0,gl.TEXTURE_2D,field,0);
  const depth=gl.createRenderbuffer();
  gl.bindRenderbuffer(gl.RENDERBUFFER,depth);
  gl.renderbufferStorage(gl.RENDERBUFFER,gl.DEPTH_COMPONENT16,fieldSize,fieldSize);
  gl.framebufferRenderbuffer(gl.FRAMEBUFFER,gl.DEPTH_ATTACHMENT,gl.RENDERBUFFER,depth);
  if(gl.checkFramebufferStatus(gl.FRAMEBUFFER)!==gl.FRAMEBUFFER_COMPLETE) throw new Error('Incomplete relief target');
  const phase=gl.getUniformLocation(relief,'phase');
  const side=gl.getUniformLocation(relief,'reverseSide');
  gl.useProgram(text);
  gl.uniform1i(gl.getUniformLocation(text,'alphabet'),1);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D,glyphs);
  gl.activeTexture(gl.TEXTURE0);

  return seconds => {
    gl.bindFramebuffer(gl.FRAMEBUFFER,target);
    gl.viewport(0,0,fieldSize,fieldSize);
    gl.enable(gl.DEPTH_TEST);
    gl.clear(gl.COLOR_BUFFER_BIT|gl.DEPTH_BUFFER_BIT);
    gl.bindTexture(gl.TEXTURE_2D,paint);
    gl.useProgram(relief);
    gl.uniform1f(phase,2*Math.PI*(seconds%8)/8);
    gl.uniform1f(side,1);
    mesh();
    gl.uniform1f(side,0);
    mesh();

    gl.bindFramebuffer(gl.FRAMEBUFFER,null);
    gl.disable(gl.DEPTH_TEST);
    gl.bindTexture(gl.TEXTURE_2D,field);
    gl.generateMipmap(gl.TEXTURE_2D);
    gl.viewport(0,0,canvas.width,canvas.height);
    gl.useProgram(text);
    quad();
  };
}
