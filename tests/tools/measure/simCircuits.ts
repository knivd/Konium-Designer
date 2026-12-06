/**
 * The circuits the SPICE simulator is measured with against ngspice (simRun.ts): Konium's own,
 * written for this, small enough to read, and between them of every kind of part the simulator
 * takes. Each is run in one or more analyses, and the signals named are set beside the reference's.
 *
 * The models are plain ones with their parameters written out here, so that both simulators work
 * from the same numbers. Makers' models are not used: none is this project's to publish.
 */
export interface SimRun {
  /** The analysis line, as SPICE takes it. */
  card: string;
  /** What is compared: node voltages (v(out)) and sources' currents (i(v1)), in lower case. */
  signals: string[];
  /** An oscillator starts from noise or a kick, so its phase is its own: its frequency and its swing are compared, from this time on. */
  oscillates?: { from: number };
}
export interface SimCircuit { name: string; what: string; parts: string; netlist: string; runs: SimRun[] }

const NPN = '.model QN NPN (IS=1e-14 BF=200 BR=4 VAF=80 RB=50 RC=2 RE=0.5 CJE=8p CJC=4p TF=0.4n TR=40n)';
const PNP = '.model QP PNP (IS=1e-14 BF=150 BR=4 VAF=60 RB=60 RC=2 RE=0.5 CJE=9p CJC=6p TF=0.6n TR=60n)';
const DIODE = '.model DS D (IS=4n N=1.9 RS=0.6 CJO=4p VJ=0.6 M=0.4 TT=6n BV=100 IBV=100u)';
const ZENER = '.model DZ D (IS=2n N=1.6 RS=4 CJO=120p BV=5.1 IBV=5m)';
const NMOS = '.model MN NMOS (LEVEL=1 VTO=0.8 KP=110u GAMMA=0.4 PHI=0.7 LAMBDA=0.04 CGSO=0.3n CGDO=0.3n CBD=20f CBS=20f TOX=10n)';
const PMOS = '.model MP PMOS (LEVEL=1 VTO=-0.9 KP=50u GAMMA=0.5 PHI=0.7 LAMBDA=0.05 CGSO=0.3n CGDO=0.3n CBD=30f CBS=30f TOX=10n)';
const NJF = '.model JN NJF (VTO=-2.5 BETA=1.2m LAMBDA=0.01 IS=10f CGS=4p CGD=3p RD=5 RS=5)';
/** A transistor with the fuller model: high-injection roll-off, leakage, both Early voltages, a substrate junction, temperature terms. */
const NPN_FULL = '.model QF NPN (IS=2e-14 BF=250 NF=1.01 VAF=70 IKF=0.08 ISE=3e-13 NE=1.6 BR=5 NR=1.02 VAR=18 IKR=0.02 ISC=1e-12 NC=1.8 RB=40 RC=1.5 RE=0.4 CJE=10p VJE=0.7 MJE=0.35 CJC=5p VJC=0.6 MJC=0.3 TF=0.5n TR=50n XTB=1.5 EG=1.11 XTI=3 CJS=2p)';
/** A MOSFET with series resistances, bulk junctions and overlap capacitances, used with its bulk away from its source. */
const NMOS_FULL = '.model MF NMOS (LEVEL=1 VTO=0.7 KP=120u GAMMA=0.6 PHI=0.65 LAMBDA=0.03 RD=20 RS=20 IS=1e-14 CBD=40f CBS=40f PB=0.8 CGSO=0.4n CGDO=0.4n CGBO=0.2n TOX=12n LD=0.05u)';
/*
 * (A VDMOS's body diode in a hard commutation, a half bridge with a dead time, is not among the circuits: the reference,
 * run as tightly as it is here, stops with its time step too small on every such circuit tried, so there is nothing to
 * set Konium's answer beside. The diode is measured where the reference answers: its curve, by the drain swept below zero.)
 */
/** A power MOSFET as a VDMOS model, N-channel and P-channel: threshold knee, triode scaling, gain falling with the gate drive, series resistances, both gate capacitances, the body diode with its resistance, capacitance and transit time. */
const VDMOS_N = '.model PWN VDMOS (VTO=2.8 KP=18 LAMBDA=0.01 THETA=0.03 MTRIODE=1.2 KSUBTHRES=0.12 RD=30m RS=12m RG=4 RDS=20meg CGS=900p CGDMAX=600p CGDMIN=40p A=0.6 CJO=350p IS=40p N=1.1 RB=20m VJ=0.75 M=0.4 TT=20n)';
const VDMOS_P = '.model PWP VDMOS (pchan VTO=-2.4 KP=9 LAMBDA=0.015 RD=60m RS=20m RG=6 CGS=700p CGDMAX=450p CGDMIN=35p A=0.5 CJO=280p IS=60p RB=30m)';
/** An amplifier with one pole and an output resistance (gain 200,000, 5 Hz, so a 1 MHz unity-gain frequency). */
const OPAMP = `.subckt AMP inp inn out
RIN inp inn 2meg
E1 a 0 inp inn 200k
R1 a b 1k
C1 b 0 31.83u
E2 c 0 b 0 1
RO c out 75
.ends`;

export const SIM_CIRCUITS: SimCircuit[] = [
  {
    name: 'Divider and the four controlled sources', what: 'A resistor network driving a voltage-controlled voltage source (E), a voltage-controlled current source (G), a current-controlled current source (F) and a current-controlled voltage source (H)',
    parts: 'R V I E G F H',
    netlist: `V1 in 0 DC 12
R1 in a 10k
R2 a 0 4.7k
I1 0 b DC 2m
R3 b 0 1.5k
E1 c 0 a 0 3
R4 c d 2.2k
VS d 0 DC 0
G1 0 e a b 1m
R5 e 0 3.3k
F1 0 f VS 5
R6 f 0 680
H1 g 0 VS 2k
R7 g 0 1k`,
    runs: [{ card: '.op', signals: ['v(a)', 'v(b)', 'v(c)', 'v(e)', 'v(f)', 'v(g)', 'i(v1)', 'i(vs)'] }, { card: '.dc V1 0 12 0.5', signals: ['v(a)', 'v(e)', 'v(f)', 'v(g)'] }],
  },
  {
    name: 'RC low-pass filter', what: 'One resistor and one capacitor: the corner at 1.59 kHz, and the answer to a pulse',
    parts: 'R C V',
    netlist: `V1 in 0 DC 0 AC 1 PULSE(0 5 0.1m 1u 1u 1m 2m)
R1 in out 1k
C1 out 0 100n`,
    runs: [{ card: '.ac dec 20 10 1meg', signals: ['v(out)'] }, { card: '.tran 5u 4m', signals: ['v(out)'] }],
  },
  {
    name: 'Series RLC, ringing', what: 'An underdamped resonant circuit at 5.03 kHz: its peak in frequency and its ringing after a step',
    parts: 'R L C V',
    netlist: `V1 in 0 DC 0 AC 1 PULSE(0 1 0.1m 1u 1u 5m 10m)
R1 in a 22
L1 a out 10m
C1 out 0 100n`,
    runs: [{ card: '.ac dec 40 100 100k', signals: ['v(out)'] }, { card: '.tran 2u 3m', signals: ['v(out)', 'i(v1)'] }],
  },
  {
    name: 'Coupled inductors', what: 'A transformer of two coupled inductors (K = 0.98) into a load: its ratio over frequency and a sine through it',
    parts: 'R L K V',
    netlist: `V1 in 0 DC 0 AC 1 SIN(0 10 1k)
R1 in p 1
L1 p 0 100m
L2 s 0 25m
K1 L1 L2 0.98
R2 s 0 100`,
    runs: [{ card: '.ac dec 20 10 100k', signals: ['v(s)'] }, { card: '.tran 5u 3m', signals: ['v(s)', 'i(v1)'] }],
  },
  {
    name: 'Diode: its curve and a rectifier', what: 'A diode swept forward and into breakdown, and the same diode as a half-wave rectifier with a smoothing capacitor',
    parts: 'D R C V',
    netlist: `V1 in 0 DC 0 SIN(0 10 50)
D1 in out DS
C1 out 0 47u
R1 out 0 1k
VD x 0 DC 0
D2 x y DS
R2 y 0 10
${DIODE}`,
    runs: [{ card: '.dc VD -1 2 0.02', signals: ['v(y)', 'i(vd)'] }, { card: '.tran 50u 60m', signals: ['v(out)'] }],
  },
  {
    name: 'Bridge rectifier and a Zener regulator', what: 'Four diodes from a floating 50 Hz source, a reservoir capacitor, and a 5.1 V Zener diode fed through a resistor',
    parts: 'D R C V',
    netlist: `V1 a b DC 0 SIN(0 12 50)
RG b 0 1meg
D1 a p DS
D2 b p DS
D3 0 a DS
D4 0 b DS
C1 p 0 220u
R1 p z 220
D5 0 z DZ
R2 z 0 2.2k
${DIODE}
${ZENER}`,
    runs: [{ card: '.tran 50u 80m', signals: ['v(p)', 'v(z)', 'v(a,b)'] }],
  },
  {
    name: 'Common-emitter amplifier', what: 'One NPN transistor with a bias divider, an emitter resistor bypassed by a capacitor, and coupling capacitors',
    parts: 'Q R C V',
    netlist: `VCC vcc 0 DC 12
V1 in 0 DC 0 AC 1 SIN(0 5m 1k)
C1 in b 10u
R1 vcc b 47k
R2 b 0 10k
Q1 c b e QN
RC vcc c 4.7k
RE e 0 1k
CE e 0 100u
C2 c out 10u
RL out 0 10k
${NPN}`,
    runs: [{ card: '.op', signals: ['v(b)', 'v(c)', 'v(e)', 'i(vcc)'] }, { card: '.ac dec 20 10 10meg', signals: ['v(out)'] }, { card: '.tran 5u 4m', signals: ['v(out)'] }],
  },
  {
    name: 'Differential pair with a current mirror', what: 'Two NPN transistors on a tail current, loaded by a PNP mirror: its bias, and its output as one input is swept past the other',
    parts: 'Q R V I',
    netlist: `VCC vcc 0 DC 10
VEE vee 0 DC -10
V1 inp 0 DC 0
V2 inn 0 DC 0
Q1 c1 inp t QN
Q2 out inn t QN
Q3 c1 c1 vcc QP
Q4 out c1 vcc QP
I1 t vee DC 1m
RL out 0 100k
${NPN}
${PNP}`,
    runs: [{ card: '.op', signals: ['v(c1)', 'v(out)', 'v(t)', 'i(vcc)'] }, { card: '.dc V1 -0.1 0.1 0.002', signals: ['v(out)', 'v(t)'] }],
  },
  {
    name: 'Push-pull output stage', what: 'An NPN and a PNP emitter follower with two diodes of bias, driving 100 ohms: its transfer curve and a 1 kHz sine',
    parts: 'Q D R V',
    netlist: `VCC vcc 0 DC 12
VEE vee 0 DC -12
V1 in 0 DC 0 SIN(0 5 1k)
R1 vcc bn 2.2k
D1 bn in DS
D2 in bp DS
R2 bp vee 2.2k
Q1 vcc bn en QN
Q2 vee bp ep QP
R3 en out 1
R4 ep out 1
RL out 0 100
${NPN}
${PNP}
${DIODE}`,
    runs: [{ card: '.dc V1 -8 8 0.1', signals: ['v(out)'] }, { card: '.tran 5u 2m', signals: ['v(out)'] }],
  },
  {
    name: 'MOSFET: its curves and an amplifier', what: 'An N-channel MOSFET (level 1) swept in gate and drain, and the same as a common-source amplifier',
    parts: 'M R C V',
    netlist: `VDD vdd 0 DC 5
VG g 0 DC 1.5
VDS d 0 DC 2.5
M1 d g 0 0 MN W=20u L=1u
V1 in 0 DC 0 AC 1 SIN(0 10m 10k)
C1 in g2 100n
R1 vdd g2 680k
R2 g2 0 220k
M2 d2 g2 0 0 MN W=20u L=1u
RD vdd d2 10k
${NMOS}`,
    runs: [{ card: '.dc VDS 0 5 0.1 VG 1 3 0.5', signals: ['i(vds)'] }, { card: '.op', signals: ['v(g2)', 'v(d2)', 'i(vdd)'] }, { card: '.ac dec 20 100 100meg', signals: ['v(d2)'] }, { card: '.tran 1u 400u', signals: ['v(d2)'] }],
  },
  {
    name: 'CMOS inverter', what: 'A P-channel and an N-channel MOSFET: the transfer curve, and a pulse into a 100 fF load',
    parts: 'M C V',
    netlist: `VDD vdd 0 DC 3.3
V1 in 0 DC 0 PULSE(0 3.3 1n 0.2n 0.2n 4n 10n)
M1 out in vdd vdd MP W=20u L=1u
M2 out in 0 0 MN W=10u L=1u
CL out 0 100f
${NMOS}
${PMOS}`,
    runs: [{ card: '.dc V1 0 3.3 0.02', signals: ['v(out)', 'i(vdd)'] }, { card: '.tran 20p 20n', signals: ['v(out)'] }],
  },
  {
    name: 'JFET source follower', what: 'An N-channel JFET with its gate to ground through a resistor and a source resistor',
    parts: 'J R C V',
    netlist: `VDD vdd 0 DC 15
V1 in 0 DC 0 AC 1 SIN(0 0.5 1k)
C1 in g 100n
RG g 0 1meg
J1 vdd g s JN
RS s 0 2.2k
C2 s out 10u
RL out 0 10k
${NJF}`,
    runs: [{ card: '.op', signals: ['v(s)', 'i(vdd)'] }, { card: '.ac dec 20 10 10meg', signals: ['v(out)'] }, { card: '.tran 5u 3m', signals: ['v(out)'] }],
  },
  {
    name: 'Active filter on a subcircuit', what: 'A second-order Sallen-Key low-pass filter at 1 kHz round an amplifier given as a subcircuit (one pole, 1 MHz)',
    parts: 'X E R C V',
    netlist: `V1 in 0 DC 0 AC 1 PULSE(0 1 0.2m 1u 1u 5m 10m)
R1 in a 11.25k
R2 a p 11.25k
C1 a out 20n
C2 p 0 10n
X1 p out out AMP
RL out 0 10k
${OPAMP}`,
    runs: [{ card: '.ac dec 30 10 1meg', signals: ['v(out)'] }, { card: '.tran 5u 4m', signals: ['v(out)'] }],
  },
  {
    name: 'Transistor, the fuller model', what: 'An NPN transistor with high-injection roll-off, leakage currents, both Early voltages and a substrate junction: its base and collector currents over five decades, its output curves, and its gain over frequency at 10 mA',
    parts: 'Q R C V I',
    netlist: `VC c 0 DC 3
VB b 0 DC 0.7
Q1 c b 0 0 QF
VCC vcc 0 DC 10
I1 0 b2 DC 60u
RB b2 0 1meg
Q2 c2 b2 0 0 QF
RC vcc c2 470
V1 in 0 DC 0 AC 1
C1 in b2 1u
${NPN_FULL}`,
    runs: [{ card: '.dc VB 0.3 0.9 0.01', signals: ['i(vc)', 'i(vb)'] }, { card: '.dc VC 0 5 0.1 VB 0.6 0.8 0.05', signals: ['i(vc)'] }, { card: '.op', signals: ['v(c2)', 'v(b2)', 'i(vcc)'] }, { card: '.ac dec 20 100 1g', signals: ['v(c2)'] }],
  },
  {
    name: 'MOSFET with its bulk biased', what: 'An N-channel MOSFET with series resistances and junction capacitances, its source lifted off its bulk by a resistor (the body effect): its curves, and its gain over frequency',
    parts: 'M R C V',
    netlist: `VDD vdd 0 DC 5
VG g 0 DC 2 AC 1
M1 d g s 0 MF W=40u L=1u
RD vdd d 4.7k
RS s 0 1k
CL d 0 200f
${NMOS_FULL}`,
    runs: [{ card: '.dc VG 0 5 0.05', signals: ['v(d)', 'v(s)'] }, { card: '.op', signals: ['v(d)', 'v(s)', 'i(vdd)'] }, { card: '.ac dec 20 1k 10g', signals: ['v(d)', 'v(s)'] }],
  },
  {
    name: 'At 85 degrees', what: 'A diode, two transistors (the plain model and the fuller one), an N-channel and a P-channel MOSFET and a JFET at 85 degrees Celsius: the temperature laws of their currents, and of their junctions\' capacitances',
    parts: 'D Q M J R V',
    netlist: `.options temp=85
V1 a 0 DC 5 AC 1
R1 a d 10k
D1 d 0 DS
R2 a b 470k
Q1 c b 0 QN
R3 a c 2.2k
VG g 0 DC 1.5
M1 m g 0 0 MN W=20u L=1u
R4 a m 10k
VG2 g2 0 DC 3.5
M2 n g2 a a MP W=20u L=1u
R5 n 0 10k
J1 a 0 js JN
R6 js 0 2.2k
R7 a b2 220k
Q2 c2 b2 0 QF
R8 a c2 1k
${DIODE}
${NPN}
${NPN_FULL}
${NMOS}
${PMOS}
${NJF}`,
    runs: [{ card: '.op', signals: ['v(d)', 'v(b)', 'v(c)', 'v(m)', 'v(n)', 'v(js)', 'v(c2)', 'v(b2)'] }, { card: '.dc V1 0 5 0.1', signals: ['v(d)', 'v(c)', 'v(m)', 'v(n)', 'v(js)', 'v(c2)'] }, { card: '.ac dec 10 1k 1g', signals: ['v(d)', 'v(c)', 'v(m)', 'v(n)', 'v(js)', 'v(c2)'] }],
  },
  {
    name: 'Behavioural sources', what: 'Sources given by expressions: a product of two voltages, a limiter, and a current that follows a square law',
    parts: 'B R V',
    netlist: `V1 a 0 DC 0 SIN(0 2 1k)
V2 b 0 DC 0.5 SIN(0.5 0.5 5k)
B1 m 0 V=V(a)*V(b)
R1 m 0 1k
B2 l 0 V=3*tanh(V(a))
R2 l 0 1k
B3 0 s I=1m*V(a)*V(a)
R3 s 0 1k`,
    runs: [{ card: '.dc V1 -2 2 0.05', signals: ['v(m)', 'v(l)', 'v(s)'] }, { card: '.tran 2u 2m', signals: ['v(m)', 'v(l)', 'v(s)'] }],
  },
  {
    name: 'Switched inductor', what: 'A voltage-controlled switch chopping 12 V into an inductor, a diode and a capacitor (a step-down converter, open loop, 100 kHz)',
    parts: 'S D L C R V',
    netlist: `VIN in 0 DC 12
VP ctl 0 DC 0 PULSE(0 5 0 50n 50n 4u 10u)
S1 in sw ctl 0 SWM
D1 0 sw DS
L1 sw out 100u
C1 out 0 22u
RL out 0 10
.model SWM SW (RON=0.05 ROFF=1meg VT=2.5 VH=0.5)
${DIODE}`,
    runs: [{ card: '.tran 50n 1.5m', signals: ['v(out)'] }],
  },
  {
    name: 'Power MOSFET (VDMOS): its curves and a switched load', what: 'An N-channel power MOSFET given as a VDMOS model, swept in drain (through its body diode into forward conduction) and in gate; a P-channel one as a high-side switch; and the N-channel one switching 2 A into a resistor through a gate resistor (the gate\'s plateau is its gate-drain capacitance at work)',
    parts: 'M (VDMOS) R V',
    netlist: `VG g 0 DC 4
VDS d 0 DC 10
M1 d g 0 PWN
VDD vdd 0 DC 24
VGP gp 0 DC 24
M2 dp gp vdd PWP
RP dp 0 12
VP drv 0 DC 0 PULSE(0 10 0.2u 20n 20n 2u 5u)
RG drv g2 47
M3 d2 g2 0 PWN
RL vdd d2 12
${VDMOS_N}
${VDMOS_P}`,
    runs: [{ card: '.dc VDS -1 10 0.1 VG 3 6 1', signals: ['i(vds)'] }, { card: '.dc VG 0 6 0.05', signals: ['i(vds)'] }, { card: '.dc VGP 24 16 -0.1', signals: ['v(dp)'] }, { card: '.tran 5n 6u', signals: ['v(d2)', 'v(g2)'] }],
  },
  {
    name: 'Astable multivibrator', what: 'Two NPN transistors cross-coupled through capacitors: a free-running oscillator of about 700 Hz',
    parts: 'Q R C V',
    netlist: `VCC vcc 0 DC 0 PULSE(0 9 0 10u 10u 1 2)
R1 vcc c1 1k
R2 vcc b2 100k
R3 vcc b1 101k
R4 vcc c2 1k
C1 c1 b2 10n
C2 c2 b1 10n
Q1 c1 b1 0 QN
Q2 c2 b2 0 QN
${NPN}`,
    runs: [{ card: '.tran 2u 12m', signals: ['v(c1)'], oscillates: { from: 4e-3 } }],
  },
  {
    name: 'Colpitts oscillator', what: 'One NPN transistor and a tank of an inductor and two capacitors: a sine of about 500 kHz',
    parts: 'Q L C R V',
    netlist: `VCC vcc 0 DC 0 PULSE(0 9 0 1u 1u 1 2)
R1 vcc b 47k
R2 b 0 22k
CB b 0 100n
Q1 c b e QN
L1 vcc c 100u
C1 c e 2.2n
C2 e 0 2.2n
RE e 0 2.2k
${NPN}`,
    runs: [{ card: '.tran 20n 600u', signals: ['v(c)'], oscillates: { from: 300e-6 } }],
  },
  {
    name: 'CMOS ring oscillator', what: 'Three inverters in a ring, each loaded with 1 pF: an oscillator whose period is the gates\' delay',
    parts: 'M C V',
    netlist: `VDD vdd 0 DC 0 PULSE(0 3.3 0 1n 1n 1 2)
M1 b a vdd vdd MP W=20u L=1u
M2 b a 0 0 MN W=10u L=1u
M3 c b vdd vdd MP W=20u L=1u
M4 c b 0 0 MN W=10u L=1u
M5 a c vdd vdd MP W=20u L=1u
M6 a c 0 0 MN W=10u L=1u
CA a 0 1p
CB b 0 1.1p
CC c 0 1p
${NMOS}
${PMOS}`,
    runs: [{ card: '.tran 20p 60n', signals: ['v(a)'], oscillates: { from: 20e-9 } }],
  },
];

/** A circuit and one of its analyses as a netlist both simulators read: a title, the circuit, the analysis, the end. */
export function netlistOf(c: SimCircuit, run: SimRun): string {
  return `* ${c.name}\n${c.netlist}\n${run.card}\n.end\n`;
}
