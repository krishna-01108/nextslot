from datetime import date, timedelta

from db import get_conn, init_db

DOCTORS = [
    ("Dr. Anjali Sharma", "general physician", 400),
    ("Dr. Rohit Verma", "pediatrician", 500),
    ("Dr. Meera Iyer", "dermatologist", 600),
]
TIMES = ["10:00", "11:00", "12:00", "16:00", "17:00"]

init_db()
conn = get_conn()
conn.execute("DELETE FROM appointments")
conn.execute("DELETE FROM slots")
conn.execute("DELETE FROM doctors")

for name, spec, fee in DOCTORS:
    conn.execute(
        "INSERT INTO doctors (name, speciality, fee) VALUES (?, ?, ?)",
        (name, spec, fee),
    )

doctor_ids = [r["id"] for r in conn.execute("SELECT id FROM doctors")]
today = date.today()
for d in range(0, 14):
    day = today + timedelta(days=d)
    if day.weekday() == 6:  # clinic closed on Sunday
        continue
    for doc_id in doctor_ids:
        for t in TIMES:
            conn.execute(
                "INSERT INTO slots (doctor_id, date, time) VALUES (?, ?, ?)",
                (doc_id, day.isoformat(), t),
            )

conn.commit()
conn.close()
print("Seeded doctors and slots.")