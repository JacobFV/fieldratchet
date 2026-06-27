// Generate the bundled example .kicad_sch files + their board config.
import * as fs from "fs";
import * as path from "path";
import { genSchematic, PartSpec, SchSpec } from "../core/schemgen";

const EX_DIR = path.join(__dirname, "..", "..", "examples");

let gx = 0, gy = 0;
function nextPos(): { x: number; y: number } {
  const p = { x: 30 + gx * 35, y: 30 + gy * 35 };
  gx++;
  if (gx >= 6) { gx = 0; gy++; }
  return p;
}
function resetGrid() { gx = 0; gy = 0; }

// compact part builder: pins is padNum -> net (name defaults to net)
function part(ref: string, value: string, symName: string, footprint: string, pins: Record<string, string>): PartSpec {
  const at = nextPos();
  const pinObj: PartSpec["pins"] = {};
  for (const [num, net] of Object.entries(pins)) pinObj[num] = { name: net, net };
  return { ref, value, symName, footprint, at, pins: pinObj };
}

interface ExampleDef {
  name: string;
  title: string;
  board: { width: number; height: number; diffPairs?: { p: string; n: string; spacing: number }[] };
  parts: PartSpec[];
  description: string;
}

function buckImu(): ExampleDef {
  resetGrid();
  const parts: PartSpec[] = [
    part("U1", "ESP32-S3", "MCU", "Package_QFN:QFN-56-1EP_7x7mm", {
      "1": "3V3", "2": "GND", "3": "USB_DP", "4": "USB_DM", "5": "IMU_SDA",
      "6": "IMU_SCL", "7": "XTAL1", "8": "XTAL2", "9": "3V3", "10": "GND",
      "11": "EN", "12": "GPIO0",
    }),
    part("U2", "TPS62160", "Regulator", "Package_TO_SOT_SMD:SOT-23-6", {
      "1": "SW", "2": "GND", "3": "FB_3V3", "4": "EN", "5": "VIN", "6": "GND",
    }),
    part("L1", "2.2uH", "L", "Inductor_SMD:L_Power_5x5", { "1": "SW", "2": "3V3" }),
    part("C1", "10uF", "C", "Capacitor_SMD:C_0805", { "1": "VIN", "2": "GND" }),
    part("C2", "22uF", "C", "Capacitor_SMD:C_0805", { "1": "3V3", "2": "GND" }),
    part("R1", "100k", "R", "Resistor_SMD:R_0402", { "1": "3V3", "2": "FB_3V3" }),
    part("R2", "33k", "R", "Resistor_SMD:R_0402", { "1": "FB_3V3", "2": "GND" }),
    part("C3", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("C4", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("J1", "USB_C", "USB", "Connector_USB:USB_C_Receptacle", {
      "1": "GND", "2": "VIN", "4": "USB_DP", "5": "USB_DM", "9": "GND", "10": "GND",
    }),
    part("U4", "USBLC6", "Diode", "Package_TO_SOT_SMD:SOT-23-6", {
      "1": "USB_DP", "2": "GND", "3": "USB_DM", "4": "USB_DP", "5": "VIN", "6": "USB_DM",
    }),
    part("U3", "ICM42688", "IMU", "Package_QFN:QFN-24_3x3mm", {
      "1": "3V3", "2": "GND", "3": "IMU_SDA", "4": "IMU_SCL", "5": "3V3", "6": "GND",
    }),
    part("C5", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("Y1", "40MHz", "Crystal", "Crystal:Crystal_SMD_3225", {
      "1": "XTAL1", "2": "GND", "3": "XTAL2", "4": "GND",
    }),
    part("TP1", "3V3", "TestPoint", "TestPoint:TestPoint_Pad_D1.5mm", { "1": "3V3" }),
    part("TP2", "GND", "TestPoint", "TestPoint:TestPoint_Pad_D1.5mm", { "1": "GND" }),
  ];
  return {
    name: "buck_imu", title: "Buck + ESP32 + IMU sensor board",
    board: { width: 52, height: 40, diffPairs: [{ p: "USB_DP", n: "USB_DM", spacing: 0.18 }] },
    parts,
    description: "ESP32-S3 with a TPS62160 buck regulator, USB-C, an ICM-42688 IMU and a 40MHz crystal. The buck switching node and the sensitive IMU/USB nets must be kept apart.",
  };
}

function motorDriver(): ExampleDef {
  resetGrid();
  const parts: PartSpec[] = [
    part("U1", "STM32G0", "MCU", "Package_QFP:LQFP-48", {
      "1": "3V3", "2": "GND", "3": "PWM_A", "4": "PWM_B", "5": "ISENSE",
      "6": "IMU_SDA", "7": "IMU_SCL", "8": "USB_DP", "9": "USB_DM", "10": "GND",
    }),
    part("U2", "DRV8313", "MotorDriver", "Package_QFP:HTSSOP-28", {
      "1": "VMOT", "2": "GND", "3": "PWM_A", "4": "PWM_B", "5": "MOTOR_A",
      "6": "MOTOR_B", "7": "GATE", "8": "GND",
    }),
    part("U3", "TPS54331", "Regulator", "Package_TO_SOT_SMD:SOT-23-6", {
      "1": "SW", "2": "GND", "3": "3V3", "4": "EN", "5": "VMOT", "6": "GND",
    }),
    part("L1", "10uH", "L", "Inductor_SMD:L_Power_5x5", { "1": "SW", "2": "3V3" }),
    part("C1", "47uF", "C", "Capacitor_SMD:C_1206", { "1": "VMOT", "2": "GND" }),
    part("C2", "22uF", "C", "Capacitor_SMD:C_0805", { "1": "3V3", "2": "GND" }),
    part("Q1", "NMOS", "Mosfet", "Package_TO_SOT_SMD:SOT-23", { "1": "GATE", "2": "MOTOR_A", "3": "GND" }),
    part("J1", "PWR", "Conn", "Connector:ScrewTerminal_1x02_P5.0mm", { "1": "VMOT", "2": "GND" }),
    part("J2", "MOTOR", "Conn", "Connector:ScrewTerminal_1x03_P5.0mm", { "1": "MOTOR_A", "2": "MOTOR_B", "3": "GND" }),
    part("U4", "INA240", "ADC", "Package_TO_SOT_SMD:SOT-23-6", {
      "1": "ISENSE", "2": "GND", "3": "MOTOR_A", "4": "MOTOR_B", "5": "3V3", "6": "ISENSE",
    }),
    part("C3", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("C4", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("J3", "USB_C", "USB", "Connector_USB:USB_C_Receptacle", {
      "1": "GND", "2": "VMOT", "4": "USB_DP", "5": "USB_DM", "9": "GND",
    }),
  ];
  return {
    name: "motor_driver", title: "BLDC motor driver board",
    board: { width: 64, height: 46, diffPairs: [{ p: "USB_DP", n: "USB_DM", spacing: 0.18 }] },
    parts,
    description: "STM32G0 + DRV8313 motor driver with a buck regulator and an INA240 current sensor. High-current motor nets and the buck must stay away from the sense/logic.",
  };
}

function rfSensor(): ExampleDef {
  resetGrid();
  const parts: PartSpec[] = [
    part("U1", "nRF52840", "MCU", "Package_QFN:QFN-48", {
      "1": "3V3", "2": "GND", "3": "RF", "4": "SDA", "5": "SCL",
      "6": "XTAL1", "7": "XTAL2", "8": "3V3", "9": "GND", "10": "SWDIO",
    }),
    part("ANT1", "2.4GHz", "Antenna", "RF_Antenna:Antenna_Chip", { "1": "RF" }),
    part("U2", "MP2359", "Regulator", "Package_TO_SOT_SMD:SOT-23-6", {
      "1": "SW", "2": "GND", "3": "3V3", "4": "EN", "5": "VBAT", "6": "GND",
    }),
    part("L1", "4.7uH", "L", "Inductor_SMD:L_Power_5x5", { "1": "SW", "2": "3V3" }),
    part("C1", "10uF", "C", "Capacitor_SMD:C_0805", { "1": "VBAT", "2": "GND" }),
    part("C2", "10uF", "C", "Capacitor_SMD:C_0805", { "1": "3V3", "2": "GND" }),
    part("U3", "BME280", "Sensor", "Package_LGA:LGA-8", { "1": "3V3", "2": "GND", "3": "SDA", "4": "SCL" }),
    part("C3", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("C4", "100nF", "C", "Capacitor_SMD:C_0402", { "1": "3V3", "2": "GND" }),
    part("Y1", "32MHz", "Crystal", "Crystal:Crystal_SMD_3225", { "1": "XTAL1", "2": "GND", "3": "XTAL2", "4": "GND" }),
    part("J1", "BATT", "Conn", "Connector:PinHeader_1x02", { "1": "VBAT", "2": "GND" }),
    part("R1", "4.7k", "R", "Resistor_SMD:R_0402", { "1": "3V3", "2": "SDA" }),
    part("R2", "4.7k", "R", "Resistor_SMD:R_0402", { "1": "3V3", "2": "SCL" }),
  ];
  return {
    name: "rf_sensor", title: "BLE RF sensor board",
    board: { width: 46, height: 34 },
    parts,
    description: "nRF52840 BLE SoC with a chip antenna, a buck regulator and a BME280 environmental sensor. The antenna needs a clear board-edge keepout away from the switching regulator.",
  };
}

function writeExample(def: ExampleDef) {
  const dir = path.join(EX_DIR, def.name);
  fs.mkdirSync(dir, { recursive: true });
  const spec: SchSpec = { name: def.name, title: def.title, parts: def.parts };
  fs.writeFileSync(path.join(dir, `${def.name}.kicad_sch`), genSchematic(spec));
  const cfg = {
    name: def.name,
    title: def.title,
    description: def.description,
    board: { width: def.board.width, height: def.board.height, diffPairs: def.board.diffPairs || [] },
  };
  fs.writeFileSync(path.join(dir, "fieldratchet.json"), JSON.stringify(cfg, null, 2));
  console.log(`  wrote examples/${def.name}/${def.name}.kicad_sch  (${def.parts.length} parts)`);
}

function main() {
  fs.mkdirSync(EX_DIR, { recursive: true });
  console.log("Generating example schematics...");
  [buckImu(), motorDriver(), rfSensor()].forEach(writeExample);
  // index
  const index = ["buck_imu", "motor_driver", "rf_sensor"].map((n) => {
    const cfg = JSON.parse(fs.readFileSync(path.join(EX_DIR, n, "fieldratchet.json"), "utf8"));
    return { name: n, title: cfg.title, description: cfg.description, schematic: `${n}/${n}.kicad_sch`, config: `${n}/fieldratchet.json` };
  });
  fs.writeFileSync(path.join(EX_DIR, "index.json"), JSON.stringify(index, null, 2));
  console.log("Done. examples/index.json written.");
}

main();
