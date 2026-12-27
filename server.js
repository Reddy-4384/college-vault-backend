const express = require("express");
const cors = require("cors");
require("dotenv").config();
const db = require("./db");

const app = express();
app.use(cors());
app.use(express.json());

// Helper: convert Google Drive share link to embeddable preview link
function toDrivePreviewUrl(url) {
  if (!url) return url;
  const match = url.match(/\/d\/([a-zA-Z0-9_-]+)/);
  if (match && match[1]) {
    return `https://drive.google.com/file/d/${match[1]}/preview`;
  }
  return url;
}

// Health check
app.get("/api/health", async (req, res) => {
  try {
    await db.query("SELECT 1");
    res.json({ ok: true, message: "Backend and MySQL are connected" });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

// ---------------- SUBJECTS ----------------

// GET all subjects (optional filter: ?semester=2-2)
app.get("/api/subjects", async (req, res) => {
  try {
    const { semester } = req.query;
    let query = "SELECT * FROM subjects";
    const params = [];

    if (semester) {
      query += " WHERE semester = ?";
      params.push(semester);
    }

    query += " ORDER BY semester ASC, name ASC";
    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST add a new subject (for 3-1, 3-2, 4-1, 4-2 later)
app.post("/api/subjects", async (req, res) => {
  try {
    const { semester, course_code, name } = req.body;
    if (!semester || !name) {
      return res.status(400).json({ error: "semester and name are required" });
    }

    const [result] = await db.query(
      "INSERT INTO subjects (semester, course_code, name) VALUES (?, ?, ?)",
      [semester.trim(), (course_code || "").trim(), name.trim()]
    );

    res.status(201).json({
      id: result.insertId,
      semester: semester.trim(),
      course_code: (course_code || "").trim(),
      name: name.trim(),
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ---------------- MATERIALS (PDFs) ----------------

// GET materials with optional filters
app.get("/api/materials", async (req, res) => {
  try {
    const { semester, subject_id, category, search, starred } = req.query;

    let query = `
      SELECT m.*, s.semester, s.name AS subject_name, s.course_code
      FROM materials m
      JOIN subjects s ON m.subject_id = s.id
      WHERE 1=1
    `;
    const params = [];

    if (semester) {
      query += " AND s.semester = ?";
      params.push(semester);
    }
    if (subject_id) {
      query += " AND m.subject_id = ?";
      params.push(subject_id);
    }
    if (category && category !== "All") {
      query += " AND m.category = ?";
      params.push(category);
    }
    if (starred === "true") {
      query += " AND m.is_starred = TRUE";
    }
    if (search) {
      query += " AND (m.title LIKE ? OR m.unit LIKE ? OR s.name LIKE ? OR s.course_code LIKE ?)";
      const like = `%${search}%`;
      params.push(like, like, like, like);
    }

    query += " ORDER BY m.is_starred DESC, m.created_at DESC";
    const [rows] = await db.query(query, params);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// POST add a new PDF material
app.post("/api/materials", async (req, res) => {
  try {
    const { subject_id, title, category, unit, pdf_url } = req.body;
    if (!subject_id || !title || !pdf_url) {
      return res
        .status(400)
        .json({ error: "subject_id, title, and pdf_url are required" });
    }

    const previewUrl = toDrivePreviewUrl(pdf_url.trim());

    const [result] = await db.query(
      `INSERT INTO materials (subject_id, title, category, unit, pdf_url)
       VALUES (?, ?, ?, ?, ?)`,
      [
        subject_id,
        title.trim(),
        category || "Notes",
        (unit || "").trim(),
        previewUrl,
      ]
    );

    res.status(201).json({
      id: result.insertId,
      subject_id,
      title: title.trim(),
      category: category || "Notes",
      unit: (unit || "").trim(),
      pdf_url: previewUrl,
      is_starred: 0,
      revised_count: 0,
    });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH toggle star
app.patch("/api/materials/:id/star", async (req, res) => {
  try {
    const { id } = req.params;
    await db.query(
      "UPDATE materials SET is_starred = NOT is_starred WHERE id = ?",
      [id]
    );
    const [rows] = await db.query(
      "SELECT id, is_starred FROM materials WHERE id = ?",
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// PATCH increment revised count
app.patch("/api/materials/:id/revise", async (req, res) => {
  try {
    const { id } = req.params;
    await db.query(
      "UPDATE materials SET revised_count = revised_count + 1 WHERE id = ?",
      [id]
    );
    const [rows] = await db.query(
      "SELECT id, revised_count FROM materials WHERE id = ?",
      [id]
    );
    if (!rows.length) return res.status(404).json({ error: "Not found" });
    res.json(rows[0]);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// DELETE a material
app.delete("/api/materials/:id", async (req, res) => {
  try {
    const { id } = req.params;
    const [result] = await db.query("DELETE FROM materials WHERE id = ?", [id]);
    if (result.affectedRows === 0) {
      return res.status(404).json({ error: "Not found" });
    }
    res.json({ ok: true, id });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});
app.get("/", (req, res) => {
  res.send("College Vault API is running 🚀");
});
const PORT = process.env.PORT || 5000;
app.listen(PORT, () => {
  console.log(`College Vault backend running on http://localhost:${PORT}`);
});
