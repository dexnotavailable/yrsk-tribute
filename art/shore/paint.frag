#version 430
uniform sampler2D film;
uniform sampler2D grain;
uniform vec2 size;
uniform float turn;
uniform bool portrait;
out vec4 frag;
float luma(vec3 rgb) {
    return dot(rgb,vec3(.29,.57,.14));
}
vec4 brush(vec2 point) {
    vec2 part=fract(point);
    return textureLod(grain,(floor(point)+part*part*(3.-2.*part)+.5)/512.,0.);
}
float valueAt(vec2 uv,float depth) {
    return luma(textureLod(film,uv,depth).rgb);
}
vec2 gradient(vec2 uv,vec2 stepSize,float level) {
    return vec2(valueAt(uv+vec2(stepSize.x,0.),level)-valueAt(uv-vec2(stepSize.x,0.),level),
                valueAt(uv+vec2(0.,stepSize.y),level)-valueAt(uv-vec2(0.,stepSize.y),level));
}

vec3 pigment(vec2 uv,vec2 tangent,vec2 normal,float level) {
    vec3 mixed=vec3(0.);
    float weights=0.;
    for(int index=0;index<4;index++) {
        vec2 direction=tangent*(index%2==0?-1.:1.);
        vec2 tilt=normal*(index<2?-1.:1.);
        vec3 mean=vec3(0.);
        float variance=0.;
        for(int sampleIndex=0;sampleIndex<9;sampleIndex++) {
            vec2 offset=.5*(direction*float(sampleIndex%3)+tilt*float(sampleIndex/3));
            vec3 tap=textureLod(film,uv+offset,level).rgb;
            mean+=tap;
            variance+=luma(tap)*luma(tap);
        }
        mean/=9.;
        float spread=max(0.,variance/9.-luma(mean)*luma(mean));
        float weight=1./(1.+spread*spread*380000.);
        mixed+=weight*mean;
        weights+=weight;
    }
    return mixed/weights;
}

void main() {
    vec2 uv=gl_FragCoord.xy/size;
    vec2 units=vec2(size.y/size.x,1.);
    vec2 paper=uv/units;
    float scale=log2(size.y/2160.);
    vec4 source=textureLod(film,uv,0.);
    vec3 raw=source.rgb;
    float subject=source.a;
    float ocean=smoothstep(.015,.26,raw.b-raw.r)*(1.-subject);
    vec2 wind=portrait?vec2(.78,.626):vec2(.87,.5);
    vec2 coordinates=vec2(dot(paper,wind),dot(paper,vec2(-wind.y,wind.x)));
    vec2 displacement=vec2(sin(2.*turn),cos(2.*turn))*.006*ocean;
    vec4 brushwork=brush((coordinates+displacement)*vec2(26.,157.));
    vec4 bristles=brush((coordinates+displacement)*vec2(86.,770.));
    float dab=brushwork.x*.65+bristles.y*.35-.5;
    vec2 grad=gradient(uv,units*.003,2.75+scale);
    vec2 axis=normalize(vec2(-grad.y,grad.x)+vec2(.001,.0003));
    if(axis.x<0.) axis=-axis;
    vec2 tangent=normalize(mix(wind,axis,smoothstep(.018,.17,length(grad)))+.38*(brushwork.zw-.5));
    vec2 normal=vec2(-tangent.y,tangent.x);
    float radius=mix(.0098,.0021,subject)*(1.+.63*dab);
    vec2 jitter=units*(.00065*(bristles.zw-.5)+.0024*normal*dab)*(1.-.78*subject);
    vec3 paint=pigment(uv+jitter,tangent*units*radius,normal*units*radius*.49,1.97+scale-.93*subject);
    vec3 ground=mix(raw,paint,.74-.52*subject+.082*ocean);
    float lum=luma(ground);
    vec3 inkColor=mix(vec3(.13,.175,.338),vec3(.035,.224,.328),ocean);
    float shift=clamp((raw.r-raw.g)*3.2,0.,1.);
    float shadow=1.-smoothstep(.485,.546,lum+.04*dab);
    vec3 graded=ground*vec3(1.025,1.,.99);
    graded=mix(graded,graded*vec3(.76,.87,1.06)+vec3(.056,.049,.104),shadow*(1.-shift*.87));
    float wash=smoothstep(.662,.707,lum+.044*dab);
    graded+=vec3(.034,.029,.008)*wash*(1.-ocean);
    graded=mix(graded,vec3(.29,.446,.708),.14*ocean*shadow);
    graded+=vec3(-.062,.035,.079)*ocean*(.38+wash*.62);
    float linen=textureLod(grain,uv*size/512.,0.).w-.5;
    float bands=mix(11.,7.,subject);
    float stepping=fract(lum*bands+.54+.24*dab);
    graded+=((.5-stepping)/bands)*(.4+.25*subject+.15*ocean);
    graded+=.05*dab+.024*linen;
    vec2 edge=gradient(uv+jitter,units*.00097,1.25+scale);
    float darken=length(edge)*(.82+.42*brushwork.g);
    float graphite=smoothstep(.082,.415,darken)*(.207+.46*subject);
    float outside=textureLod(film,uv+jitter+normal*.0017*units,1.85+scale).a;
    float inside=textureLod(film,uv+jitter-normal*.0017*units,1.85+scale).a;
    float shape=smoothstep(.28,.81,abs(outside-inside))*(.78+.25*dab);
    float line=max(graphite,shape)*(.97-.52*shift);
    graded=mix(graded,inkColor,line*(1.-.42*shift));
    float foil=smoothstep(.87,.997,luma(raw)+dab*.082);
    graded=mix(graded,vec3(1.,.998,.964)+.29*max(raw-1.,0.),foil*(.74-.5*line));
    float dry=smoothstep(.02,.10,raw.r-raw.b)*(1.-subject);
    graded+=(raw-ground)*dry*.32;
    vec2 sandPoint=paper*356.;
    vec4 flecks=textureLod(grain,(floor(sandPoint)+.5)/512.,0.);
    float fleck=length(fract(sandPoint)-.5-.56*(flecks.rg-.5));
    graded+=dry*step(.86,flecks.w)*(1.-smoothstep(.10,.29,fleck))*(flecks.z-.52)*.36;
    graded+=max(vec3(0.),raw-1.)*.45;
    frag=vec4(graded,subject);
}
