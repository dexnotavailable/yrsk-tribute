#version 430
uniform sampler2D substrate;
uniform sampler2D grain;
uniform sampler2D elevation;
uniform sampler2D state;
uniform sampler2D drift;
uniform sampler2D shoreline;
uniform vec2 size;
uniform bool portrait;
uniform float turn;
uniform float exposureWeight;
layout(location=0) out vec4 frag;
layout(location=1) out vec4 motion;
const vec2 area=vec2(2.4,1.6);
const vec2 sea=vec2(.671,.741);
const vec2 coast=vec2(.741,-.671);
const mat2 spin=mat2(.8,.6,-.6,.8);
const vec3 sun=vec3(1.,.96,.834);

float sat(float value) {
    return clamp(value,0.,1.);
}
vec2 orbit(float frequency) {
    return vec2(cos(turn*frequency),sin(turn*frequency));
}
vec4 noise4(vec2 point) {
    vec2 cell=floor(point);
    vec2 part=fract(point);
    return textureLod(grain,(cell+part*part*(3.-2.*part)+.5)/512.,0.);
}
float fbm(vec2 point) {
    float signal=0.;
    float weight=.5;
    for(int level=0;level<5;level++) {
        signal+=weight*noise4(point).x;
        weight*=.52;
        point=spin*point*2.03+vec2(7.13,27.1);
    }
    return signal;
}
vec2 circles(vec2 point) {
    vec2 cell=floor(point);
    vec2 part=fract(point);
    vec2 near=vec2(4.);
    for(int vertical=-1;vertical<=1;vertical++)
        for(int horizontal=-1;horizontal<=1;horizontal++) {
            vec2 offset=vec2(horizontal,vertical);
            vec2 seed=textureLod(grain,(cell+offset+.5)/512.,0.).xy;
            vec2 delta=offset+seed*.94+.03-part;
            float value=dot(delta,delta);
            near=vec2(min(near.x,value),min(near.y,max(near.x,value)));
        }
    return sqrt(near);
}

float lace(vec2 field) {
    vec2 pair=circles(field);
    float rim=pair.y-pair.x;
    return (1.-smoothstep(.018,.17,rim))*(.34+.66*smoothstep(.16,.49,pair.x));
}
vec2 ripples(vec2 water) {
    vec2 result=vec2(0.);
    float gain=.68;
    for(int step=0;step<5;step++) {
        vec2 shift=orbit(float(1+step))*.62;
        result+=(noise4(water+shift).zy-.5)*gain;
        water=water*spin*2.05;
        gain*=.64;
    }
    return result;
}
float stars(vec2 point,float time) {
    vec2 cell=floor(point);
    vec4 randoms=textureLod(grain,(cell+.5)/512.,0.);
    vec2 delta=abs(fract(point)-.5-.5*(randoms.yz-.5));
    float flash=pow(sat(sin(randoms.x*894.+time*6.)),18.);
    float ray=exp(-135.*min(delta.x,delta.y)-12.*max(delta.x,delta.y));
    return step(.82,randoms.w)*flash*(ray*2.+.44*exp(-70.*dot(delta,delta)));
}

float taper(float distanceToStroke,float radius) {
    return 1.-smoothstep(radius*.52,radius,abs(distanceToStroke));
}

vec3 swell(vec3 waterColor,vec2 plane,vec2 brush,float distanceIn,float cycle) {
    float progress=fract(cycle*3.+.014);
    float rising=smoothstep(.01,.21,progress);
    float falling=1.-smoothstep(.874,.999,progress);
    float beat=.73+.27*cos(turn+.54);
    float along=plane.x+.024*sin(turn*2.+4.*plane.x);
    vec2 wind=noise4(vec2(along*5.+1.4,.52*progress+2.1)).rg;
    float crest=.794-progress*1.024+.076*(wind.r-.5)+.042*sin(6.4*along+turn);
    float face=plane.y-crest;
    float weight=rising*falling*smoothstep(.012,.112,distanceIn);
    if(weight<.0001 || abs(face)>.42) return waterColor;
    vec2 fold=vec2(along,face);
    float sweep=sin(16.*along+turn*3.+7.*face);
    float ridges=face+.015*sweep+.007*brush.x+.029*(wind.g-.5);
    float slope=exp(-pow(abs((ridges+.058)/.084),2.));
    float back=exp(-pow(abs((ridges-.084)/.09),2.));
    vec3 result=mix(waterColor,waterColor*vec3(.54,.76,.96)+vec3(.005,.02,.054),slope*.86);
    result+=vec3(.037,.16,.119)*back;
    vec2 drag=fold*vec2(12.,28.)+vec2(brush.y,.54*brush.x)+.37*orbit(2.);
    float scrape=fbm(drag);
    float fill=smoothstep(.22,.74,scrape+.25*wind.r);
    float lip=ridges+.037*(scrape-.52)+.006*sin(39.*along+turn*4.);
    float shade=taper(lip+.011,.025+.021*wind.g);
    float glass=taper(lip-.016,.054);
    result=mix(result,vec3(.038,.391,.592),shade*.30);
    result=mix(result,vec3(.36,.94,.931),glass*fill*.53);
    float lift=smoothstep(.32,.83,progress)*beat;
    float knot=noise4(vec2(8.*along-.7*progress,3.2*progress)).y;
    float breaking=smoothstep(.23,.64,knot*.67+scrape*.4+.14*lift);
    float thickness=.006+.026*lift*lift*breaking;
    float torn=noise4(vec2(71.*along+brush.x,11.*lip)).r;
    float lipWhite=taper(lip+.011*(torn-.48)*lift,thickness+.004);
    float skip=smoothstep(.31,.59,scrape+.19*wind.r+.17*lift);
    float crestWhite=lipWhite*skip*breaking*smoothstep(.05,.69,progress);
    float soft=taper(lip-.022-.015*wind.g,.035+.032*lift);
    float cap=smoothstep(.44,.66,scrape+.1*brush.x+.18*knot)*soft*lift;
    result=mix(result,vec3(.675,.895,.987),cap*.82);
    result=mix(result,vec3(.904,.974,1.),sat(crestWhite+.51*cap*breaking));
    float slash=taper(lip-.073-.015*brush.x,.004+.004*fill)*smoothstep(.56,.78,knot+.18*brush.y);
    result+=vec3(.19,.24,.19)*slash;
    return mix(waterColor,result,weight);
}

vec3 brushSea(vec3 color,vec2 plane,vec2 brush,float distanceIn) {
    float openWater=smoothstep(.072,.34,distanceIn);
    if(openWater==0.) return color;
    float longWave=sin(9.*plane.x+.7*sin(17.*plane.y)+turn*2.);
    float eddy=sin(23.*plane.y+turn*6.+longWave);
    vec2 canvas=plane+vec2(.027*eddy,.025*longWave+.009*eddy)+.016*brush;
    vec2 coord=vec2(canvas.x*4.8,canvas.y*10.+turn*3./6.2831853);
    float brushValue=0.;
    float reflection=0.;
    for(int band=0;band<2;band++) {
        vec2 loc=coord+vec2(.45,.44)*float(band);
        vec2 cell=floor(loc);
        vec4 seed=noise4(vec2(cell.x,mod(cell.y,3.)+27.));
        vec2 part=fract(loc)-.5;
        float tip=1.-smoothstep(.01,.47,abs(part.x));
        float arc=part.y+.52*part.x*part.x-.17*(seed.y-.5)+.16*part.x;
        float body=taper(arc,.002+tip*(.096+.11*seed.g));
        float cut=taper(arc-.058,.001+tip*.028);
        float sunlit=smoothstep(.29,.64,seed.x+.24*brush.x);
        brushValue+=body*tip*(seed.g-.34);
        reflection+=cut*tip*sunlit;
    }
    vec3 stroke=mix(vec3(.14,.45,.74),vec3(.64,.991,1.),smoothstep(.27,.74,color.g));
    color+=brushValue*vec3(.11,.162,.196)*openWater;
    return mix(color,stroke,reflection*.67*openWater);
}

vec3 plume(float position,float rise,float phase,float curl) {
    float bend=.16*sin(phase+.6*position)+.48*rise*rise;
    float lateral=position-bend;
    float mound=exp(-pow(abs(1.95*position+.34),2.));
    float edge=.19+.55*mound+.067*cos(12.*position+phase);
    float foot=(1.-smoothstep(edge-.106,edge+.048,rise))*(1.-smoothstep(.35,.95,abs(position)));
    vec2 loop=vec2(1.54*(lateral+.02),rise-.6);
    float radial=length(loop);
    float hookMask=smoothstep(-.12,.18,loop.y-loop.x*.81);
    float hook=taper(radial-.395,.105+.035*clamp(-lateral,-1.,1.))*hookMask;
    float mouth=taper(radial,.33)*smoothstep(.04,.24,rise)*curl;
    float dash=taper(radial-.57,.034)*smoothstep(.17,.49,loop.y-.62*abs(loop.x));
    float crest=max(foot,hook*curl)*(1.-mouth);
    return vec3(crest,mouth,dash*curl);
}

vec3 whitewater(vec3 base,vec2 plane,float distanceIn,vec3 line,vec4 trace,vec2 brush,float storm) {
    if(distanceIn<-.085 || distanceIn>.26) return base;
    float rush=smoothstep(-.03,.205,-line.g);
    float ebb=smoothstep(.025,.208,line.g);
    float along=plane.x+.021*sin(5.*plane.x+turn*2.)-.24*dot(trace.yz,coast);
    vec2 pigment=noise4(vec2(13.*along,3.1*line.r)+.19*orbit(2.)).rg;
    float squeeze=sat(.28+.46*rush+.3*trace.x+.24*pigment.y-.08*ebb);
    float flank=distanceIn+.007*brush.x;
    float phase=3.*turn+.57*sin(5.*along+turn);
    float pulse=.5+.5*cos(phase);
    float scud=.69+.18*sin(turn+along*6.)+.18*cos(turn*2.-4.*along);
    float spread=(.063+.06*rush+.030*pulse)*scud;
    float rise=(flank+.009*brush.y+.01*(pigment.y-.5))/max(.041,spread);
    float slide=along+.104*sin(turn+.4)+.042*sin(phase)+.012*brush.x;
    vec3 left=plume(-(slide+.354)*4.27,rise*.9,phase,.37+.55*rush);
    vec3 right=plume((slide-.338)*3.83,rise*1.14,phase+2.8,.24+.53*rush);
    vec3 center=plume((slide+.017)*6.3,rise*1.08,phase-1.32,0.);
    vec3 banks=max(left,max(right,center));
    float fan=banks.x;
    vec2 foamUV=vec2(along,flank+.255*line.r)+.005*brush;
    vec2 froth=circles(foamUV*vec2(37.,52.));
    vec2 foamGrain=circles(foamUV*vec2(96.,128.)+.46*brush);
    float torn=fbm(foamUV*vec2(26.,47.)+.2*orbit(3.));
    float cuts=(1.-smoothstep(.14,.31,froth.x))*smoothstep(.41,.67,torn);
    float fine=(1.-smoothstep(.09,.21,foamGrain.x))*.45;
    float skirts=smoothstep(-.001,.005,flank+.007*torn);
    float pocket=smoothstep(.012,.046,distanceIn);
    float light=smoothstep(.27,.68,torn+.19*brush.x+.15*pigment.x);
    vec3 milk=mix(vec3(.53,.776,.893),vec3(.912,.959,.994),light);
    float frothing=fan*skirts*smoothstep(.125,.43,torn+.14*pigment.g);
    float coverage=frothing*(1.-pocket*(.76*cuts+fine));
    float drop=taper(flank+.002,.006+.006*squeeze);
    vec3 color=mix(base,base*vec3(.79,.83,.933),drop*fan*.34);
    color=mix(color,vec3(.16,.687,.84),banks.y*.51*skirts);
    color=mix(color,milk,.91*sat(coverage));
    float curlInk=banks.z*smoothstep(.24,.57,storm+.14*brush.y);
    float rim=taper(flank-.0008,.0013+.0031*pigment.g)*smoothstep(.24,.75,torn+.12*fan);
    color=mix(color,vec3(.987,1.,1.),sat(curlInk+rim)*smoothstep(-.008,.0,distanceIn));
    float lost=1.-smoothstep(.025,.133,abs(flank-.016));
    float scatter=smoothstep(.48,.73,torn+.34*trace.w+.11*ebb);
    float beads=taper(foamGrain.x-.211,.064)+.71*(1.-smoothstep(.075,.183,froth.x));
    float brine=sat(scatter*beads)*lost*smoothstep(-.078,-.021,distanceIn);
    float raft=smoothstep(.44,.93,trace.w+.48*storm+.13*fan)*taper(flank-.066,.098);
    float fragments=raft*(.45*beads+.56*taper(froth.x-.235+.15*(torn-.5),.052+.088*torn));
    return mix(color,vec3(.945,.987,1.),sat(brine*(.46+.39*ebb)+fragments));
}

vec3 tidePools(vec3 color,vec2 plane,float along,float distanceIn,float time,float ebb) {
    if(distanceIn<-.247 || distanceIn>=0.) return color;
    vec3 prior=textureLod(shoreline,vec2(.5+.5*plane.x,time-.057),0.).rgb;
    float foamLine=.76*mix(prior.x,prior.z,.47)+.016+.013*sin(28.*along+turn);
    float streak=plane.y-foamLine;
    vec2 washed=vec2(along-.025*sin(14.*streak+2.*turn),streak);
    float ragged=fbm(washed*vec2(15.,42.));
    float curl=taper(streak+(ragged-.5)*.055,.039);
    vec2 beads=circles(washed*vec2(118.,144.)+.28*ragged);
    float ring=taper(beads.x-.29,.082);
    float leading=taper(streak+(ragged-.58)*.043,.0075);
    float bubbles=smoothstep(.48,.72,ragged+ring*.14)*curl;
    float film=smoothstep(.46,.69,ragged)*leading;
    float wake=taper(distanceIn+.07,.167)*smoothstep(0.,.032,-distanceIn);
    float life=smoothstep(.02,.101,prior.g+ebb*.3)*wake;
    color=mix(color,vec3(.42,.69,.81),life*bubbles*.25);
    return mix(color,vec3(.958,.992,1.),sat(life*(.69*bubbles*ring+.66*film)));
}

float throwDrops(vec2 relative,float age,float side,float strength,float seed) {
    float spray=0.;
    for(int drop=0;drop<11;drop++){
        vec4 roll=noise4(vec2(float(drop)+47.*side,seed));
        float flight=(age-.22*roll.z)/(.42+.50*roll.y);
        if(flight<=0. || flight>=1.) continue;
        float height=4.*flight*(1.-flight);
        vec2 origin=coast*(side*(.041+.038*roll.w))+sea*(.026+.035*roll.z);
        vec2 drift=strength*(coast*side*(.025+.117*roll.x)-sea*(.058+.12*roll.y));
        vec2 arc=vec2(0.,strength*(.027+.074*roll.z));
        vec2 tip=origin+flight*drift+height*arc;
        vec2 direction=normalize(drift+4.*(1.-2.*flight)*arc);
        vec2 local=relative-tip;
        float radius=(.00165+.0043*roll.w*roll.w)*strength;
        vec2 ovate=vec2(dot(local,direction)/mix(2.9,1.1,height),dot(local,vec2(-direction.y,direction.x)));
        float bead=1.-smoothstep(.44*radius,radius+.00051,length(ovate));
        spray=max(spray,bead*smoothstep(.01,.36,height));
    }
    return spray;
}

vec2 fork(vec2 span,float age,float direction,float strength) {
    float release=smoothstep(.05,.36,age)*(1.-smoothstep(.57,1.22,age));
    float reach=.038+strength*(.032+.156*smoothstep(.0,.94,age));
    float lateral=direction*span.x;
    float stroke=(lateral-.028)/reach;
    float tip=smoothstep(-.06,.28,stroke)*(1.-smoothstep(.7,1.01,stroke));
    float lift=sin(3.14159265*clamp(stroke,0.,1.));
    float tail=.028-.14*smoothstep(.04,1.16,age);
    float bend=tail+strength*(.038*lift-.026*sin(6.3*stroke+2.*age+direction*.72)+.039*stroke);
    float width=.003+.011*lift*strength;
    float fleck=fbm(vec2(lateral*41.,(span.y-tail)*68.)+.36*age);
    bend+=.019*(fleck-.47);
    float brush=taper(span.y-bend,width);
    float strokelets=taper(span.y-bend-width*1.7,.003)*smoothstep(.24,.77,lift);
    float curl=taper(span.y-bend+width*.8,.005)*smoothstep(.1,.73,lift);
    float behind=taper(span.y-bend+.01,.026);
    float split=smoothstep(.25,.58,fleck+.25*(1.-stroke)-.18*age);
    return release*tip*vec2((max(brush,.84*strokelets)+.48*curl)*split,behind*.69);
}

vec3 impactFoam(vec3 base,vec2 foot,float distanceIn,float cycle) {
    if(length(foot)>.34) return base;
    vec3 color=base;
    for(int index=0;index<3;index++){
        float start=float[3](3.94,9.16,14.59)[index];
        float age=16.*fract(cycle-start/16.);
        if(age>2.45) continue;
        float strength=float[3](.7,.89,1.03)[index];
        float pulse=smoothstep(0.,.28,age)*(1.-smoothstep(.52,2.45,age));
        vec2 span=vec2(dot(foot,coast),dot(foot,sea));
        float radius=length(span*vec2(.84,1.));
        float wave=radius-.06-strength*(.151*age-.029*age*age);
        float crest=wave+.003*sin(54.*span.x+8.*age)+.003*sin(span.y*68.-age*3.);
        float bright=taper(crest,.0045+.0016*sin(63.*span.x+age*3.));
        float glow=taper(crest-.022,.019);
        float skip=smoothstep(.16,.71,noise4(span*15.+.32*age).r);
        float ripple=pulse*skip*smoothstep(.005,.045,distanceIn)*smoothstep(.18,.71,skip);
        color=mix(color,color*vec3(.8,.878,.944),ripple*taper(crest+.011,.013));
        color=mix(color,vec3(.868,.977,1.),ripple*(bright+.28*glow));
        vec2 jets=max(fork(span,age,1.,strength),fork(span,age-.16,-1.,strength*.72));
        jets*=smoothstep(-.042,.008,distanceIn);
        color=mix(color,vec3(.21,.67,.86),jets.y*.4);
        color=mix(color,vec3(.967,1.,1.),sat(jets.x));
        float wrap=age-.62-.12*sin(24.*span.x);
        float flow=smoothstep(-.25,.03,wrap)*(1.-smoothstep(.21,.76,wrap));
        float crescent=length(vec2(span.x*.82,span.y))-.049-.042*wrap;
        float pockets=fbm(span*vec2(42.,59.)+.83*age);
        float runnel=taper(crescent+.017*(pockets-.43),.012+.015*pockets);
        float collar=runnel*flow*(1.-smoothstep(-.022,.016,span.y))*smoothstep(.27,.48,pockets);
        collar*=smoothstep(-.029,.018,distanceIn);
        color=mix(color,vec3(.815,.952,1.),collar);
        float drops=max(throwDrops(foot,age,1.,strength,33.+float(index)),throwDrops(foot,age-.042,-1.,strength,69.+float(index)));
        color=mix(color,vec3(1.2,1.24,1.28),drops);
    }
    return color;
}
void main() {
    vec2 screen=gl_FragCoord.xy/size;
    vec2 center=portrait?vec2(.528,.515):vec2(.626,.47);
    vec2 point=(screen-center)*vec2(size.x/size.y,-1.)*(portrait?1.135:.95);
    if(portrait) point=mat2(.994522,.104528,-.104528,.994522)*point;
    vec2 uv=.5+point/area;
    float across=dot(point,sea);
    float along=dot(point,coast);
    vec2 plane=vec2(along,across);
    vec2 texel=1./area;
    vec3 plate=textureLod(substrate,uv,0.).rgb;
    vec3 relief=texture(elevation,uv).rgb;
    float altitude=relief.r;
    float cork=relief.g;
    float glass=relief.b*smoothstep(.073,.238,altitude);
    float subject=sat(glass+cork);
    vec4 salt=noise4(point*580.);
    vec2 chop=noise4(point*73.+.22*orbit(3.)).yz-.5;
    vec2 detail=ripples(plane*vec2(10.,15.)+.31*orbit(2.));
    vec2 sampleUV=uv+.004*detail*texel;
    vec4 fluid=texture(state,sampleUV);
    vec4 trace=texture(drift,sampleUV);
    float time=turn/6.2831853+.5/float(textureSize(shoreline,0).y);
    vec3 line=textureLod(shoreline,vec2(.5+.5*along,time),0.).rgb;
    vec2 foot=point+vec2(.055,.136);
    float offset=dot(coast,foot);
    float swept=along+.034*sin(turn*2.+along*3.);
    vec2 shoreNoise=noise4(vec2(6.*swept,1.9*line.r)).xy;
    float lobesAtEdge=.015*sin(24.*swept+turn+2.9*shoreNoise.x)
                     +.0045*sin(55.*swept-2.*turn+3.5*shoreNoise.y)+.002*sin(97.*swept+turn);
    float bow=.031*exp(-offset*offset/.0065)*exp(-pow(abs((line.r+.22)/.16),2.));
    float distanceIn=across-.76*line.r-.012-lobesAtEdge-bow;
    float inland=1.-smoothstep(.005,.132,distanceIn);
    vec2 velocity=mix(fluid.yz/max(fluid.x,.002),sea*line.g*.685,inland);
    float depth=mix(max(0.,distanceIn)*.106,fluid.x,smoothstep(.043,.26,distanceIn));
    float wash=smoothstep(.0,.047,distanceIn)*(1.-smoothstep(.078,.26,altitude));
    float submerged=(1.-subject)+glass*wash;
    float contact=smoothstep(-.0018,.006,distanceIn);
    float water=contact*submerged;
    vec2 flow=portrait?mat2(.994522,-.104528,.104528,.994522)*velocity:velocity;
    float wet=smoothstep(-.055,.044,across-.76*line.b-.012-lobesAtEdge*.45)*submerged;
    motion=vec4(flow*vec2(1.,-1.)*water,water,wet);
    float speckle=noise4(point*260.).x;
    float dapple=fbm(point*4.+.057*orbit(1.));
    float broad=fbm(point*2.6+vec2(3.8,2.6));
    float damp=smoothstep(-.32,-.19,across+.058*(broad-.46));
    vec3 sand=plate+vec3(.054,.041,.015)*(1.-subject);
    sand=mix(sand,sand*vec3(.917,.932,.959),damp*(1.-subject));
    float sunward=smoothstep(.13,.51,detail.y+.286*detail.x);
    float sheen=.055+.024*detail.y+.02*detail.x+.012*sin(102.*across+3.*sin(14.*along)-2.*turn);
    vec3 reflectedSky=vec3(.34,.72,.926)*(.85+.29*broad);
    vec3 mirror=mix(sand*vec3(.89,.92,.942),reflectedSky,.135+.15*dapple);
    mirror+=vec3(.82,.94,1.1)*sheen+sun*.29*sunward;
    sand=mix(sand,mirror,wet*(1.-subject));
    sand+=((salt.g-.5)*.046+(speckle-.5)*.026)*(1.-subject);
    sand+=(broad-.52)*vec3(.04,.047,.052)*(1.-subject);
    vec2 shadowPoint=point+vec2(.157,.132);
    float pool=exp(-pow(abs(shadowPoint.x)/.134,4.)-pow(abs(shadowPoint.y)/.091,4.));
    float lens=abs(shadowPoint.y+.021*cos(shadowPoint.x*25.)+.005*(dapple-.5));
    sand+=pool*(vec3(.018,.036,.071)+vec3(.146,.285,.29)*exp(-lens*125.))*(1.-glass);
    float rim=textureLod(elevation,uv+vec2(.0038,.006)*texel,1.).x;
    sand*=1.-.32*(1.-glass)*smoothstep(.08,.28,rim);
    float arc=fbm(plane*vec2(13.,24.)+.44*orbit(1.));
    float shine=pow(sat((plate.g+plate.b)*.65-.32+.2*arc),6.);
    sand+=vec3(.024,.035,.057)*glass;
    sand+=glass*(sun*shine*(.079+.13*sin(3.*turn+along*18.))+.075*(arc-.48));
    float refraction=lace(plane*vec2(12.,22.)+.19*detail+.71*orbit(2.));
    sand+=vec3(.092,.16,.159)*glass*refraction*smoothstep(-.04,.075,across);
    float cyan=glass*smoothstep(.015,.107,plate.g-plate.r);
    sand-=cyan*vec3(.245,.056,.018);
    sand+=.063*vec3(.47,.93,.99)*glass*wet;
    float shadow=smoothstep(.39,.84,dapple+.21*(broad-.5))*smoothstep(.48,1.18,length(point-.03))*.2;
    sand*=mix(vec3(1.),vec3(.68,.78,.925),shadow);
    float radiance=smoothstep(.38,.73,dapple);
    sand+=radiance*.018*sun;
    float extent=smoothstep(.001,.032,depth);
    vec2 transport=vec2(dot(trace.yz,coast),dot(trace.yz,sea));
    vec2 current=plane+vec2(.011,.016)*detail-.21*transport;
    vec2 oscillation=orbit(2.);
    float swing=.036*sin(turn*3.+across*7.+.41*sin(along*5.+turn)-.62);
    vec2 track=current+vec2(.018*sin(5.*along+turn),mix(-.59*line.r,swing,smoothstep(.025,.34,distanceIn)));
    float driftNoise=fbm(track*vec2(20.,28.)+orbit(2.)*.45);
    vec2 rippleUV=uv+(sea*detail.y+coast*detail.x)*(.004+.037*extent)*texel;
    vec3 sampleMask=textureLod(elevation,rippleUV,1.).rgb;
    float bends=1.-sat(sampleMask.g+sampleMask.b);
    vec3 underneath=mix(sand,texture(substrate,rippleUV).rgb,.68*bends);
    float bath=1.-exp(-max(depth-.001,0.)*35.);
    float fringe=1.-smoothstep(.001,.018,depth);
    float deep=smoothstep(.009,.079,depth+.023*(broad-.5)+.011*(arc-.5));
    vec3 tint=mix(vec3(.079,.707,.707),vec3(.043,.192,.394),deep);
    vec3 shallow=underneath*vec3(.76,.94,.975)+vec3(.036,.046,.052);
    vec3 ocean=mix(shallow,tint,bath);
    ocean+=vec3(.011,.055,.078)*(driftNoise-.37);
    vec2 folds=track*vec2(8.,12.)+orbit(1.)*.8;
    vec2 warp=(noise4(folds+oscillation*.5).xz-.5)*.91+detail*.31;
    vec2 pattern=folds+warp;
    float focus=lace(pattern)*smoothstep(.3,.63,driftNoise);
    float glints=pow(sat(.36+.67*detail.x+.84*detail.y+.06*(salt.z-.5)),5.);
    float spark=pow(sat(.34+.86*detail.y-.37*detail.x+.14*chop.x),9.);
    ocean+=vec3(.27,.44,.38)*focus*(.12+.58*(1.-deep))*extent*(.36+.8*arc);
    vec3 reflected=vec3(.54,.78,.99);
    ocean=mix(ocean,reflected,.134+.23*detail.y+.23*(dapple-.45));
    float breakerPhase=turn*9.+38.*across+1.1*sin(13.*along+turn*2.)+2.*detail.x;
    float rolling=smoothstep(.5,.95,cos(breakerPhase))*(.3+.7*driftNoise);
    float reflectedLine=smoothstep(.942,.996,cos(breakerPhase-.19))*smoothstep(.52,.71,driftNoise);
    float cloud=fbm(vec2(plane.x*2.35,plane.y*4.8)+orbit(1.)*.39);
    float dapples=smoothstep(.34,.64,cloud);
    float offshoreMix=smoothstep(.135,.53,distanceIn);
    float stencil=smoothstep(.42,.55,cloud+.064*detail.x);
    vec3 cobalt=mix(vec3(.076,.282,.605),vec3(.24,.69,.832),stencil);
    ocean=mix(ocean,cobalt,offshoreMix*.275);
    ocean+=vec3(.048,.094,.083)*rolling+vec3(.24,.23,.2)*reflectedLine;
    ocean+=sun*(glints*.67+spark*.71)*(.23+.77*dapples)+(.079*detail.y+.045*detail.x)*vec3(.68,.98,1.);
    ocean=brushSea(ocean,plane,detail,distanceIn);
    ocean=swell(ocean,plane,detail,distanceIn,turn/6.2831853);
    float deformation=fbm(track*vec2(19.,32.)+.45*detail+.36*orbit(2.))-.5;
    vec2 shreds=track*vec2(8.5,15.)+.22*detail+.2*warp;
    float web=lace(shreds)*smoothstep(.32,.61,driftNoise+.16*deformation);
    float storm=fbm(shreds*1.52+detail*.24);
    vec2 bubbles=circles(shreds*7.7+.16*detail);
    float ring=1.-smoothstep(.015,.095,abs(bubbles.x-.245));
    float boiling=trace.x*smoothstep(.02,.081,distanceIn);
    float push=clamp(-dot(velocity,sea)*5.,0.,1.);
    float roller=1.-smoothstep(.007,.019,depth);
    float sheet=sat(.42*boiling+.29*roller+.18*push+.36*fringe);
    sheet*=smoothstep(.0004,.0026,depth);
    vec2 pockets=circles(shreds*1.61+vec2(.1,.35)*deformation);
    float lobes=1.-smoothstep(.29,.45,pockets.x+.26*deformation);
    float shelf=1.-smoothstep(.024,.135,distanceIn);
    float runup=smoothstep(.038,.203,abs(line.g));
    float tongues=noise4(vec2(swept*20.,line.r*4.)).b;
    float width=.007+.033*tongues+.016*lobes+.024*runup;
    float front=1.-smoothstep(.003,width,distanceIn+.021*deformation);
    float churn=.48*sheet+.46*shelf+deformation*.64+(storm-.49)*.5+.19*lobes;
    float crest=smoothstep(.52,.758,churn);
    float breaker=1.-smoothstep(.002,.021,abs(depth-.018+.021*deformation));
    float white=sat(.68*crest+.66*front+.47*breaker*web+.16*sheet*ring);
    float trail=wet*(1.-contact)*(1.-smoothstep(.004,.058,-distanceIn))*smoothstep(.45,.76,storm+.08*lobes)*(.25+.63*ring);
    float border=(1.-smoothstep(.00022,.0036,abs(distanceIn+.001*deformation)))*(.49+.29*tongues);
    float impact=textureLod(elevation,uv,4.).b;
    float colliding=smoothstep(.02,.38,impact)*smoothstep(.001,.007,depth);
    sand*=1.-smoothstep(.04,.28,impact)*.18*(1.-subject);
    white=sat(white+.92*colliding*(.54+.51*ring+.21*storm));
    float pillow=smoothstep(.44,.73,storm+.16*lobes+.65*deformation-.27*ring);
    vec3 lip=mix(vec3(.78,.851,.884),vec3(.48,.705,.835),smoothstep(.0,.037,distanceIn));
    vec3 spume=mix(lip,vec3(.914,.955,.986),pillow);
    spume+=.036*(salt.x-.5);
    ocean=mix(ocean,underneath,.42*fringe);
    ocean=mix(ocean,spume,white);
    ocean=mix(ocean,sand,(1.-smoothstep(.001,.017,distanceIn))*(.49-.31*pillow));
    vec3 color=mix(sand,ocean,water);
    color=mix(color,vec3(.94,.98,1.),sat(trail*.85+border*.43)*submerged);
    vec2 loops=track*vec2(6.3,11.2)+.30*warp+.10*detail;
    vec2 cells=circles(loops);
    float filaments=1.-smoothstep(.012,.09,cells.y-cells.x);
    float foamWeight=(1.-smoothstep(.011,.04,depth+.013*deformation))*(.62+.38*boiling);
    float outline=smoothstep(.38,.69,storm+.1*lobes)*(1.-smoothstep(.001,.016,abs(distanceIn-.7*width+.016*deformation)));
    float laceValue=filaments*smoothstep(.31,.66,storm+.13*lobes)+.16*ring;
    float filament=smoothstep(.22,.53,laceValue*foamWeight+outline*.83+crest*.26*lobes);
    color=mix(color,vec3(.917,.957,.98),filament*submerged*smoothstep(.00035,.00127,depth));
    vec3 surf=whitewater(color,plane,distanceIn,line,trace,detail,storm);
    surf=tidePools(surf,plane,swept,distanceIn,time,line.g);
    surf=impactFoam(surf,foot,distanceIn,turn/6.2831853);
    color=mix(color,surf,submerged);
    float shimmer=stars(point*8.,turn)*sat(water*dapples*.52+glass*.64)+stars(point*18.,turn+.5)*glass*.77;
    float flash=pow(sat(.5+.5*cos(turn*3.-along*10.-1.8)),8.)*smoothstep(.8,.994,plate.r)*glass;
    color+=sun*(shimmer+wet*(1.-water)*glints*.18+flash*.63);
    color=mix(color,plate*vec3(.918,.988,1.023)+vec3(.015,.008,.003),cork);
    float lum=dot(color,vec3(.27,.64,.09));
    color=mix(vec3(lum),color,1.12);
    color=(color-.5)*1.097+.488;
    color+=vec3(-.011,.014,.052)*(1.-smoothstep(.04,.45,lum));
    vec2 edge=screen-.5;
    color*=1.-.32*dot(edge,edge);
    color+=.032*sun*exp(-2.25*length(screen-vec2(.69,.08)));
    color+=vec3(.02,.028,.056)*smoothstep(.27,.52,dot(edge,edge));
    frag=vec4(color,subject)*exposureWeight;
    motion*=exposureWeight;
}
