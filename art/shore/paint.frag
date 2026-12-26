#version 430
uniform sampler2D film;
uniform sampler2D grain;
uniform sampler2D currents;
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

vec3 beachSand(vec3 ground,vec2 paper,float wetness,float light) {
    vec2 shore=vec2(dot(paper,vec2(.745,.667)),dot(paper,vec2(-.667,.745)));
    float strand=shore.y+.026*sin(5.6*shore.x)+.008*sin(11.*shore.x+.72);
    vec4 tufts=brush(vec2(shore.x*4.1,strand*15.));
    float comb=sin(92.*strand+tufts.r*1.36);
    float swale=(smoothstep(.79,1.,comb)-.37*smoothstep(.38,.94,-comb))*.018;
    vec4 tiny=brush(paper*475.);
    vec4 mineral=brush(paper*173.);
    float stipple=tiny.r*.64+tiny.g*.21+mineral.g*.15;
    float quartz=smoothstep(.636,.89,stipple)-.88*(1.-smoothstep(.122,.323,stipple));
    vec3 sand=ground+swale*tufts.b+quartz*vec3(.091,.094,.099);
    vec2 grid=paper*vec2(74.,83.);
    vec4 seeds=textureLod(grain,(floor(grid)+.5)/512.,0.);
    vec2 local=fract(grid)-.5-(seeds.xy-.5)*.68;
    vec2 facet=local*vec2(1.,1.28);
    float dotMask=smoothstep(.72,.94,seeds.w)*(1.-smoothstep(.036,.119,length(facet)));
    vec3 tone=seeds.z<.29?vec3(.745,.548,.349):vec3(1.,.994,.923);
    sand=mix(sand,tone,dotMask*.87);
    return mix(ground,sand,smoothstep(.45,.78,light)*(1.-wetness*.76));
}

vec3 dragFoam(vec2 uv,vec3 base,vec2 flow,vec2 units,float strength){
    vec2 reach=flow*units*.034;
    vec3 trailing=vec3(0.);
    float weight=0.;
    for(int index=0;index<5;index++){
        float part=float(index+1)/5.;
        vec4 tap=textureLod(film,uv-reach*part,.8);
        float amount=(1.-.7*part)*(1.-tap.a);
        trailing+=amount*tap.rgb;
        weight+=amount;
    }
    return mix(base,trailing/max(.001,weight),strength*min(weight,1.));
}
void main() {
    vec2 uv=gl_FragCoord.xy/size;
    vec2 units=vec2(size.y/size.x,1.);
    vec2 paper=uv/units;
    float scale=log2(size.y/2160.);
    vec4 source=textureLod(film,uv,0.);
    vec3 raw=source.rgb;
    float subject=source.a;
    vec4 current=textureLod(currents,uv,0.);
    float ocean=smoothstep(.015,.26,raw.b-raw.r)*current.z;
    vec2 wind=portrait?vec2(.78,.626):vec2(.87,.5);
    vec2 coordinates=vec2(dot(paper,wind),dot(paper,vec2(-wind.y,wind.x)));
    vec2 displacement=vec2(sin(2.*turn),cos(2.*turn))*.003*current.z;
    vec4 brushwork=brush((coordinates+displacement)*vec2(26.,157.));
    vec4 bristles=brush((coordinates+displacement)*vec2(86.,770.));
    float dab=brushwork.x*.65+bristles.y*.35-.5;
    vec2 grad=gradient(uv,units*.003,2.75+scale);
    vec2 along=vec2(-grad.y,grad.x);
    vec2 tangent=normalize(wind+.38*(brushwork.zw-.5)+along*dot(wind,along)/(dot(grad,grad)+.009));
    vec2 normal=vec2(-tangent.y,tangent.x);
    float radius=mix(mix(.0025,.007,current.z),.00056,subject)*(1.+.45*dab);
    vec2 jitter=units*(.00036*(bristles.zw-.5)+.0016*normal*dab)*(1.-subject);
    vec3 paint=pigment(uv+jitter,tangent*units*radius,normal*units*radius*.49,1.97+scale-.93*subject);
    vec3 ground=mix(raw,paint,(.31+.33*current.z)*(1.-.95*subject));
    float drag=.48*smoothstep(.035,.215,length(current.xy))*(1.-subject);
    if(drag>.001) ground=dragFoam(uv,ground,current.xy,units,drag);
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
    float bands=mix(8.,11.,subject);
    float banding=sin(6.2831853*(lum*bands+.54+.17*dab))/bands;
    graded+=banding*(.024+.12*current.z+.063*subject);
    graded+=((.012+.034*current.z)*dab+.012*linen)*(1.-subject);
    vec2 edge=gradient(uv+jitter,units*.00097,1.25+scale);
    float darken=length(edge)*(.82+.42*brushwork.g);
    float graphite=smoothstep(.082,.415,darken)*(.206+.235*subject);
    float outside=textureLod(film,uv+jitter+normal*.0017*units,1.85+scale).a;
    float inside=textureLod(film,uv+jitter-normal*.0017*units,1.85+scale).a;
    float shape=smoothstep(.28,.81,abs(outside-inside))*(.78+.25*dab);
    float line=max(graphite,shape)*(.97-.52*shift);
    graded=mix(graded,inkColor,line*(1.-.42*shift));
    float foil=smoothstep(.902,1.04,luma(raw)+dab*.083);
    graded=mix(graded,vec3(1.,.998,.964)+.29*max(raw-1.,0.),foil*(.74-.5*line));
    float dry=(1.-current.z)*(1.-subject)*(1.-smoothstep(.45,.8,raw.r-raw.b));
    if(dry>.01) graded=mix(graded,beachSand(graded,paper,current.w,lum),dry);
    graded+=max(vec3(0.),raw-1.)*.38;
    graded=mix(graded,raw,.27*subject);
    frag=vec4(graded,subject);
}
