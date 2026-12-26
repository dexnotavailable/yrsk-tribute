#version 430
uniform sampler2D film;
uniform vec2 size;
uniform bool portrait;
out vec4 frag;
void main() {
    vec2 uv=gl_FragCoord.xy/size;
    vec2 dist=uv-(portrait?vec2(.528,.515):vec2(.626,.47));
    float deep=portrait?dot(dist,vec2(-.07,.96)):dist.y;
    float focus=textureLod(film,uv,0.).a;
    float lod=smoothstep(.21,.68,abs(deep))*2.1*(1.-focus);
    vec2 separate=dist*.00048*lod;
    vec3 color=textureLod(film,uv,lod).rgb;
    color.r=textureLod(film,uv+separate,lod).r;
    color.b=textureLod(film,uv-separate,lod).b;
    vec3 edge=color-textureLod(film,uv,2.).rgb;
    color+=focus*.42*clamp(edge,vec3(-.18),vec3(.18));
    vec3 soft=textureLod(film,uv,3.1).rgb;
    vec3 aura=textureLod(film,uv,5.5).rgb;
    vec3 glow=max(soft-.785,0.)*.16+max(aura-.75,0.)*.16;
    color+=glow*vec3(.94,.81,.6)*(1.-.89*focus);
    float shade=smoothstep(.25,.72,length(uv-.5));
    color=mix(color,color*vec3(.916,.956,.99),shade);
    color+=.016*vec3(.47,.78,1.)*(1.-smoothstep(.02,.68,length(uv-vec2(.93,.02))));
    color+=vec3(.028,.039,.041)*pow(1.-clamp(color.g,0.,1.),4.);
    if(portrait) {
        float light=(1.-smoothstep(.04,.51,uv.y))*(1.-smoothstep(.37,1.12,uv.x));
        color=mix(color,vec3(.88,.975,1.),.5*light);
    }
    vec3 over=max(vec3(0.),color-.866);
    color=min(vec3(.866),color)+.165*(1.-exp(-over*7.));
    frag=vec4(color,1.);
}
