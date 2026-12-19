#version 430
uniform sampler2D film;
uniform sampler2D grain;
uniform sampler2D currents;
uniform float accent;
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

vec3 dryBrush(vec3 ground,vec2 field,float wetness,float light) {
    vec2 bend=brush(field*4.2).xy-.5;
    vec2 dunes=field+vec2(.07,.042)*bend;
    dunes.y+=.043*sin(field.x*5.4+.78*sin(field.y*12.))+.022*brush(field*6.7).z;
    vec4 clay=brush(dunes*vec2(5.,11.));
    vec4 drag=brush(dunes*vec2(8.,42.)+clay.xy*.7);
    vec4 brushTip=brush(dunes*vec2(27.,145.)+drag.yz*.9);
    vec4 scratch=brush((field+.013*bend)*vec2(95.,424.));
    vec4 scumble=brush(vec2(field.x+.26*field.y,field.y-.26*field.x)*vec2(19.,72.)+clay.gb);
    float mark=clay.r*.456+drag.g*.234+brushTip.r*.12+scratch.a*.037+scumble.g*.153;
    float amber=smoothstep(.32,.36,mark)-smoothstep(.455,.476,mark);
    float sunlight=smoothstep(.59,.626,mark);
    float softshade=1.-smoothstep(.284,.327,mark);
    vec3 canvas=ground+vec3(.019,-.031,-.055)*amber;
    canvas+=vec3(.041,.077,.089)*sunlight;
    canvas-=vec3(.13,.105,.046)*softshade;
    canvas-=vec3(.047,.036,.016)*smoothstep(.56,.648,scumble.r*.64+brushTip.g*.36);
    float groove=abs(drag.y+.145*brushTip.w-.57);
    float ridge=(1.-smoothstep(.015,.043,groove))*smoothstep(.45,.7,clay.g);
    canvas+=vec3(.068,.057,.025)*ridge;
    canvas=mix(canvas,vec3(.965,.847,.662),.57*smoothstep(.75,.85,brushTip.z*.7+scratch.x*.3));
    canvas+=vec3(.067,.062,.04)*(smoothstep(.68,.77,scratch.y+.24*(drag.x-.5))-.3);
    for(int layer=0;layer<2;layer++){
        vec2 dotGrid=field*mix(vec2(40.,71.),vec2(126.,199.),float(layer));
        vec4 seeds=textureLod(grain,(floor(dotGrid)+.5)/512.,0.);
        vec2 local=fract(dotGrid)-.5-(seeds.xy-.5)*.58;
        local.x+=.51*local.y*(seeds.z-.2);
        float diamond=abs(local.x)+abs(local.y)*1.25;
        float density=clay.b*.32+brushTip.y*.31+drag.w*.37;
        float sprinkle=smoothstep(.71,.86,seeds.w+.37*(density-.62));
        float chip=1.-smoothstep(.06,.205,diamond);
        vec3 tone=seeds.z>.48?vec3(1.08,1.,.837):vec3(.531,.318,.25);
        canvas=mix(canvas,tone,chip*sprinkle*.85);
    }
    return mix(ground,canvas,smoothstep(.36,.77,light)*(1.-wetness*.46));
}

vec3 streak(vec2 uv,vec3 base,vec2 flow,vec2 units,float intensity){
    vec2 stroke=normalize(flow);
    vec2 crosswind=vec2(-stroke.y,stroke.x);
    vec2 local=uv/units;
    float tuft=brush(vec2(dot(local,stroke)*13.,dot(local,crosswind)*282.)).g;
    vec2 tip=flow*units*(.129+.119*tuft)*intensity;
    vec3 highlight=base;
    vec3 smear=vec3(0.);
    float weight=0.;
    for(int index=0;index<7;index++){
        float part=float(index+1)/7.;
        vec2 curve=crosswind*units*.005*sin(part*3.14159)*intensity;
        vec4 tap=textureLod(film,uv-tip*part+curve,.5);
        float amount=(1.-.75*part)*(1.-tap.a);
        smear+=amount*tap.rgb;
        weight+=amount;
        highlight=max(highlight,tap.rgb*(1.-part*.155)*(1.-tap.a));
    }
    vec3 paint=mix(smear/max(.001,weight),highlight,smoothstep(.22,.83,tuft));
    return mix(base,paint,.83*intensity*min(1.,weight));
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
    float radius=mix(.009,.00056,subject)*(1.+.63*dab);
    vec2 jitter=units*(.00065*(bristles.zw-.5)+.0024*normal*dab)*(1.-.78*subject);
    vec3 paint=pigment(uv+jitter,tangent*units*radius,normal*units*radius*.49,1.97+scale-.93*subject);
    vec3 ground=mix(raw,paint,(.825-.23*current.z)*(1.-.95*subject));
    float drag=accent*smoothstep(.105,.25,length(current.xy))*(1.-subject);
    if(drag>.02) ground=streak(uv,ground,current.xy,units,drag);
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
    float stepping=fract(lum*bands+.54+.24*dab);
    graded+=((.5-stepping)/bands)*(.42-.13*subject+.09*ocean);
    graded+=(.056*dab+.014*linen)*(1.-subject);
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
    if(dry>.01) graded=mix(graded,dryBrush(graded,coordinates,current.w,lum),dry);
    graded+=max(vec3(0.),raw-1.)*.38;
    graded=mix(graded,raw,.27*subject);
    frag=vec4(graded,subject);
}
