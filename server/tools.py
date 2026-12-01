from db import get_conn


def list_doctors(speciality: str | None = None) -> dict:
    conn = get_conn()
    if speciality:
        rows = conn.execute(
            "SELECT id, name, speciality, fee FROM doctors WHERE speciality LIKE ?",
            (f"%{speciality}%",),
        ).fetchall()
    else:
        rows = conn.execute("SELECT id, name, speciality, fee FROM doctors").fetchall()
    conn.close()
    return {"doctors": [dict(r) for r in rows]}


def get_available_slots(doctor_id: int, date: str) -> dict:
    conn = get_conn()
    rows = conn.execute(
        "SELECT id, time FROM slots WHERE doctor_id=? AND date=? AND is_booked=0 ORDER BY time",
        (doctor_id, date),
    ).fetchall()
    conn.close()
    if not rows:
        return {"slots": [], "note": "No free slots on this date."}
    return {"date": date, "slots": [dict(r) for r in rows]}


def book_appointment(patient_name: str, phone: str, slot_id: int) -> dict:
    digits = "".join(ch for ch in phone if ch.isdigit())
    if len(digits) != 10:
        return {"success": False, "error": "Phone number must be 10 digits. Ask the caller to repeat it."}

    conn = get_conn()
    # Atomic: only succeeds if the slot is still free.
    cur = conn.execute(
        "UPDATE slots SET is_booked=1 WHERE id=? AND is_booked=0", (slot_id,)
    )
    if cur.rowcount == 0:
        conn.close()
        return {"success": False, "error": "That slot is no longer available."}

    cur = conn.execute(
        "INSERT INTO appointments (patient_name, phone, slot_id) VALUES (?, ?, ?)",
        (patient_name, digits, slot_id),
    )
    appt_id = cur.lastrowid
    info = conn.execute(
        """SELECT d.name AS doctor, s.date, s.time
           FROM slots s JOIN doctors d ON d.id = s.doctor_id WHERE s.id=?""",
        (slot_id,),
    ).fetchone()
    conn.commit()
    conn.close()
    return {"success": True, "appointment_id": appt_id, **dict(info)}


def cancel_appointment(appointment_id: int, phone: str) -> dict:
    digits = "".join(ch for ch in phone if ch.isdigit())
    conn = get_conn()
    row = conn.execute(
        "SELECT slot_id, status FROM appointments WHERE id=? AND phone=?",
        (appointment_id, digits),
    ).fetchone()
    if not row or row["status"] != "confirmed":
        conn.close()
        return {"success": False, "error": "No active appointment found with that ID and phone number."}
    conn.execute("UPDATE appointments SET status='cancelled' WHERE id=?", (appointment_id,))
    conn.execute("UPDATE slots SET is_booked=0 WHERE id=?", (row["slot_id"],))
    conn.commit()
    conn.close()
    return {"success": True, "message": "Appointment cancelled."}