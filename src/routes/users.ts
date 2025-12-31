import express, { Request, Response } from 'express';
import pool from '../config/database';
import bcrypt from 'bcryptjs';
import jwt from 'jsonwebtoken';
import { authenticate, AuthRequest } from '../middleware/auth';

const router = express.Router();

// Register new user
router.post('/register', async (req: Request, res: Response) => {
  try {
    const { name, contact_info, location, role, password } = req.body;

    // Validation
    if (!name || !contact_info || !location || !role || !password) {
      return res.status(400).json({ error: 'All fields are required' });
    }

    if (!['Resident', 'Helper', 'Admin'].includes(role)) {
      return res.status(400).json({ error: 'Invalid role' });
    }

    // Check if user already exists
    const [existingUsers] = await pool.execute(
      'SELECT * FROM users WHERE contact_info = ?',
      [contact_info]
    );

    if (Array.isArray(existingUsers) && existingUsers.length > 0) {
      return res.status(400).json({ error: 'User with this contact info already exists' });
    }

    // Hash password
    const hashedPassword = await bcrypt.hash(password, 10);

    // Insert user
    const [result] = await pool.execute(
      'INSERT INTO users (name, contact_info, location, role, password) VALUES (?, ?, ?, ?, ?)',
      [name, contact_info, location, role, hashedPassword]
    ) as any;

    // Generate token
    const token = jwt.sign(
      { id: result.insertId, role, name },
      process.env.JWT_SECRET || 'default_secret',
      { expiresIn: '7d' }
    );

    res.status(201).json({
      message: 'User registered successfully',
      token,
      user: {
        id: result.insertId,
        name,
        contact_info,
        location,
        role
      }
    });
  } catch (error: any) {
    console.error('Registration error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Login
router.post('/login', async (req: Request, res: Response) => {
  try {
    const { contact_info, password } = req.body;

    if (!contact_info || !password) {
      return res.status(400).json({ error: 'Contact info and password are required' });
    }

    const [users] = await pool.execute(
      'SELECT * FROM users WHERE contact_info = ?',
      [contact_info]
    ) as any[];

    if (users.length === 0) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const user = users[0];
    const isValidPassword = await bcrypt.compare(password, user.password);

    if (!isValidPassword) {
      return res.status(401).json({ error: 'Invalid credentials' });
    }

    const token = jwt.sign(
      { id: user.id, role: user.role, name: user.name },
      process.env.JWT_SECRET || 'default_secret',
      { expiresIn: '7d' }
    );

    res.json({
      message: 'Login successful',
      token,
      user: {
        id: user.id,
        name: user.name,
        contact_info: user.contact_info,
        location: user.location,
        role: user.role
      }
    });
  } catch (error: any) {
    console.error('Login error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Get current user profile
router.get('/profile', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const [users] = await pool.execute(
      'SELECT id, name, contact_info, location, role, created_at FROM users WHERE id = ?',
      [req.user!.id]
    ) as any[];

    if (users.length === 0) {
      return res.status(404).json({ error: 'User not found' });
    }

    res.json(users[0]);
  } catch (error: any) {
    console.error('Get profile error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Update user profile
router.put('/profile', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const { name, contact_info, location } = req.body;
    const userId = req.user!.id;

    if (!name || !contact_info || !location) {
      return res.status(400).json({ error: 'Name, contact info, and location are required' });
    }

    await pool.execute(
      'UPDATE users SET name = ?, contact_info = ?, location = ? WHERE id = ?',
      [name, contact_info, location, userId]
    );

    res.json({ message: 'Profile updated successfully' });
  } catch (error: any) {
    console.error('Update profile error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

export default router;

