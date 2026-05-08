import { createClient } from '@supabase/supabase-js';
import dotenv from 'dotenv';

// Load env vars
dotenv.config();

const supabaseUrl = process.env.VITE_SUPABASE_URL;
const supabaseKey = process.env.VITE_SUPABASE_ANON_KEY;
const supabase = createClient(supabaseUrl, supabaseKey);

function parseDate(dateStr) {
    if (!dateStr) return new Date().toISOString();
    const parts = dateStr.split(' ');
    if (parts.length < 2) return new Date().toISOString();
    const [d, m, y] = parts[0].split('/');
    const time = parts[1];
    return new Date(`${y}-${m}-${d}T${time}+05:30`).toISOString();
}

const newReqs = [
    ["06/05/2026 17:03:41", "KPR", "005 cotton print neckar set", "32/40, 32/36", "180", "Order", "No", "Sets"]
];

const prodApprovals = [
    ["06/05/2026 17:05:19", 917, true, false, "Yes bharat"],
    ["06/05/2026 17:05:44", 918, true, false, "Yes bharat"]
];

const inhouseCutting = [];

// The user listed this under 'In house cutting', but the columns match 'Naame' perfectly 
// (Thekedar, CutToPack, LeadTime, Qty) and the Production Approval marked them as 'No' for inhouse.
const naameData = [
    [917, "06/05/2026 17:07:30", "Bharat Namdev Ji", false, 8, 360],
    [918, "06/05/2026 17:08:11", "Bharat Namdev Ji", false, 10, 180]
];

const jamaData = [];

function addDays(dateStr, days) {
    const d = new Date(dateStr);
    let added = 0;
    while (added < days) {
      d.setDate(d.getDate() + 1);
      if (d.getDay() !== 0) added++;
    }
    return d.toISOString();
}

async function run() {
    console.log("Starting bulk insert...");
    
    // Fetch max job_no
    let maxJobNo = 0;
    const { data: jobData } = await supabase.from('jobs').select('job_no');
    if (jobData && jobData.length > 0) {
        jobData.forEach(j => {
            const num = parseInt(j.job_no, 10);
            if (!isNaN(num) && num > maxJobNo) maxJobNo = num;
        });
    }

    // 1. New Requirements
    for (const req of newReqs) {
        maxJobNo++;
        const payload = {
            job_no: String(maxJobNo),
            date: parseDate(req[0]),
            prog_by: req[1],
            item: req[2],
            size: req[3],
            qty: Number(req[4]),
            reason: req[5],
            special_instruction: req[6],
            item_group: req[7]
        };
        const { error } = await supabase.from('jobs').insert([payload]);
        if (error) console.error("Error req:", error);
    }
    console.log("New Reqs done");

    // 2. Production Approval
    for (const row of prodApprovals) {
        const payload = {
            s2_actual: parseDate(row[0]),
            s2_yes_no: row[2],
            s2_inhouse: row[3] ? 'yes' : 'no',
            s2_instructions: row[4],
            s2_approver: row[4] // just copy text
        };
        const { error } = await supabase.from('jobs').update(payload).eq('job_no', row[1]);
        if (error) console.error("Error s2:", error);
    }
    console.log("Prod Appr done");

    // 3. Inhouse Cutting
    for (const row of inhouseCutting) {
        const payload = {
            s3_actual: parseDate(row[1]),
            s3_dukan_cutting: Number(row[2]),
            s3_size_details: row[3],
            s3_cutting_person: row[4]
        };
        const { error } = await supabase.from('jobs').update(payload).eq('job_no', row[0]);
        if (error) console.error("Error s3:", error);
    }
    console.log("Inhouse Cutting done");

    // 4. Naame
    for (const row of naameData) {
        const payload = {
            s4_start_date: parseDate(row[1]),
            s4_thekedar: row[2],
            s4_cut_to_pack: row[3] ? 'Yes' : 'No',
            s4_lead_time: Number(row[4]),
            s4_cutting_pcs: Number(row[5]),
            s5_jama_planned: addDays(parseDate(row[1]), Number(row[4]))
        };
        const { error } = await supabase.from('jobs').update(payload).eq('job_no', row[0]);
        if (error) console.error("Error s4:", error);
    }
    console.log("Naame done");

    // 5. Jama
    for (const row of jamaData) {
        const jobNo = row[0];
        const { data } = await supabase.from('jobs').select('*').eq('job_no', jobNo).single();
        if (!data) continue;
        
        let existingTrail = [];
        if (typeof data.s5_jama_trail === 'string') {
            try { existingTrail = JSON.parse(data.s5_jama_trail); } catch(e){}
        } else if (Array.isArray(data.s5_jama_trail)) {
            existingTrail = data.s5_jama_trail;
        }
        
        existingTrail.push({
            date: parseDate(row[1]),
            qty: Number(row[2]),
            person: 'Admin'
        });
        
        const cumJama = existingTrail.reduce((acc, curr) => acc + curr.qty, 0);
        const desired = data.s3_dukan_cutting || data.s4_cutting_pcs || data.qty || 0;
        const diff = desired - cumJama;
        const willSettle = desired > 0 && Math.abs(diff) <= 15;
        
        const payload = {
            s5_actual: parseDate(row[1]),
            s5_jama_qty: cumJama,
            s5_press: row[3],
            s5_jama_trail: JSON.stringify(existingTrail)
        };
        const { error } = await supabase.from('jobs').update(payload).eq('job_no', jobNo);
        if (error) console.error("Error s5:", error);
    }
    console.log("Jama done");
}

run().catch(console.error);
