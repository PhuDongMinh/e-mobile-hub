const PROCESSOR_URL = process.env.PROCESSOR_URL;
const PROCESSOR_TOKEN = process.env.PROCESSOR_TOKEN;
const MAX_OUTBOX = 10000; //qua thi bo message cu nhat
const BATCH_SIZE = 100;


const outbox = [];

export async function forward(messages){
    outbox.push(...messages);
    trimOutbox();
}

function trimOutbox(){
    if (outbox.length > MAX_OUTBOX) {
        const dropped = outbox.length - MAX_OUTBOX;
        outbox.splice(0, dropped);
        console.warn(`forward(): outbox full, bỏ ${dropped} message cũ nhất`);
    }
}

// Gửi 1 batch. Trả về true nếu gửi được (hoặc không có gì để gửi), false nếu lỗi.
export async function flush(){
    if(outbox.length === 0) return true;

    if(!PROCESSOR_URL) {
        console.log(`forward(): không có PROCESSOR_URL, in ra màn hình ${outbox.length} message`);
        console.table(outbox.map((m) => ({ kind: m.kind, type: m.alertType ?? m.resourceType, code: m.code ?? m.hubId, status: m.status ?? "", battery: m.batteryPercent ?? m.avgBattery ?? "" })));
        outbox.length = 0;
        return true;
    }


    const batch = outbox.splice(0, BATCH_SIZE);//copy ra batch, xoa khoi outbox



    try{
        const res = await fetch(`${PROCESSOR_URL}/internal/v1/telemetry`, {
            method: "POST",
            headers: {
                "Content-Type": "application/json",
                ...(PROCESSOR_TOKEN ? { "X-Internal-Token": PROCESSOR_TOKEN } : {})
            },
            body: JSON.stringify({ messages: batch }),
            signal: AbortSignal.timeout(5000),
        });


        if(!res.ok){
            throw new Error(`Processor error ${res.status}`);
        }
        return true;
    }catch(err){
        console.error(`forward(): send error - ${err.message}`);
        outbox.unshift(...batch); // trả batch về đầu hàng đợi, lần sau gửi lại đúng thứ tự
        trimOutbox();
        return false;
    }


}

export function outboxSize(){
    return outbox.length;
}
