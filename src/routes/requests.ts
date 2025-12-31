import express, { Response } from 'express';
import pool from '../config/database';
import { authenticate, authorize, AuthRequest } from '../middleware/auth';

const router = express.Router();

// Get all help requests (Helpers can see all, Residents see their own)
router.get('/', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const userRole = req.user!.role;
    const userId = req.user!.id;

    let query = `
      SELECT 
        hr.*,
        u1.name as resident_name,
        u1.location as resident_location,
        u2.name as helper_name
      FROM help_requests hr
      JOIN users u1 ON hr.resident_id = u1.id
      LEFT JOIN users u2 ON hr.helper_id = u2.id
    `;

    let params: any[] = [];

    // Residents see only their own requests
    if (userRole === 'Resident') {
      query += ' WHERE hr.resident_id = ?';
      params.push(userId);
    } else if (userRole === 'Helper') {
      // Helpers see all pending or their accepted requests
      query += ' WHERE hr.status = ? OR hr.helper_id = ?';
      params.push('Pending', userId);
    }
    // Admin sees all

    query += ' ORDER BY hr.created_at DESC';

    const [requests] = await pool.execute(query, params) as any[];

    res.json(requests);
  } catch (error: any) {
    console.error('Get requests error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Get single request by ID
router.get('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const requestId = parseInt(req.params.id);
    const userId = req.user!.id;
    const userRole = req.user!.role;

    const [requests] = await pool.execute(
      `SELECT 
        hr.*,
        u1.name as resident_name,
        u1.location as resident_location,
        u1.contact_info as resident_contact,
        u2.name as helper_name,
        u2.contact_info as helper_contact
      FROM help_requests hr
      JOIN users u1 ON hr.resident_id = u1.id
      LEFT JOIN users u2 ON hr.helper_id = u2.id
      WHERE hr.id = ?`,
      [requestId]
    ) as any[];

    if (requests.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = requests[0];

    // Authorization check
    if (userRole === 'Resident' && request.resident_id !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    res.json(request);
  } catch (error: any) {
    console.error('Get request error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Create new help request (Residents only)
router.post('/', authenticate, authorize('Resident', 'Admin'), async (req: AuthRequest, res: Response) => {
  try {
    const { title, description, category, attachments } = req.body;
    const residentId = req.user!.id;

    // Validation
    if (!title || !description || !category) {
      return res.status(400).json({ error: 'Title, description, and category are required' });
    }

    const [result] = await pool.execute(
      'INSERT INTO help_requests (resident_id, title, description, category, attachments, status) VALUES (?, ?, ?, ?, ?, ?)',
      [residentId, title, description, category, attachments || null, 'Pending']
    ) as any;

    const [newRequest] = await pool.execute(
      `SELECT 
        hr.*,
        u1.name as resident_name,
        u1.location as resident_location
      FROM help_requests hr
      JOIN users u1 ON hr.resident_id = u1.id
      WHERE hr.id = ?`,
      [result.insertId]
    ) as any[];

    res.status(201).json(newRequest[0]);
  } catch (error: any) {
    console.error('Create request error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Accept a request (Helpers only)
router.post('/:id/accept', authenticate, authorize('Helper', 'Admin'), async (req: AuthRequest, res: Response) => {
  try {
    const requestId = parseInt(req.params.id);
    const helperId = req.user!.id;

    // Check if request exists and is pending
    const [requests] = await pool.execute(
      'SELECT * FROM help_requests WHERE id = ?',
      [requestId]
    ) as any[];

    if (requests.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = requests[0];

    if (request.status !== 'Pending') {
      return res.status(400).json({ error: 'Request is not available for acceptance' });
    }

    if (request.resident_id === helperId) {
      return res.status(400).json({ error: 'Cannot accept your own request' });
    }

    // Update request
    await pool.execute(
      'UPDATE help_requests SET helper_id = ?, status = ? WHERE id = ?',
      [helperId, 'Accepted', requestId]
    );

    const [updatedRequest] = await pool.execute(
      `SELECT 
        hr.*,
        u1.name as resident_name,
        u1.location as resident_location,
        u2.name as helper_name
      FROM help_requests hr
      JOIN users u1 ON hr.resident_id = u1.id
      LEFT JOIN users u2 ON hr.helper_id = u2.id
      WHERE hr.id = ?`,
      [requestId]
    ) as any[];

    res.json(updatedRequest[0]);
  } catch (error: any) {
    console.error('Accept request error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Update request status
router.put('/:id/status', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const requestId = parseInt(req.params.id);
    const { status } = req.body;
    const userId = req.user!.id;
    const userRole = req.user!.role;

    // Validation
    const validStatuses = ['Pending', 'Accepted', 'In-progress', 'Completed'];
    if (!status || !validStatuses.includes(status)) {
      return res.status(400).json({ error: 'Valid status is required' });
    }

    // Get request
    const [requests] = await pool.execute(
      'SELECT * FROM help_requests WHERE id = ?',
      [requestId]
    ) as any[];

    if (requests.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = requests[0];

    // Authorization: Resident can only update their own requests, Helper can update accepted requests
    if (userRole === 'Resident' && request.resident_id !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    if (userRole === 'Helper' && request.helper_id !== userId) {
      return res.status(403).json({ error: 'Access denied' });
    }

    // Status workflow validation
    const currentStatus = request.status;
    const statusFlow: { [key: string]: string[] } = {
      'Pending': ['Accepted'],
      'Accepted': ['In-progress'],
      'In-progress': ['Completed'],
      'Completed': []
    };

    if (!statusFlow[currentStatus].includes(status) && userRole !== 'Admin') {
      return res.status(400).json({ 
        error: `Invalid status transition. Current: ${currentStatus}, Allowed: ${statusFlow[currentStatus].join(', ')}` 
      });
    }

    // Update status
    await pool.execute(
      'UPDATE help_requests SET status = ? WHERE id = ?',
      [status, requestId]
    );

    const [updatedRequest] = await pool.execute(
      `SELECT 
        hr.*,
        u1.name as resident_name,
        u1.location as resident_location,
        u2.name as helper_name
      FROM help_requests hr
      JOIN users u1 ON hr.resident_id = u1.id
      LEFT JOIN users u2 ON hr.helper_id = u2.id
      WHERE hr.id = ?`,
      [requestId]
    ) as any[];

    res.json(updatedRequest[0]);
  } catch (error: any) {
    console.error('Update status error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

// Delete request (Resident can delete their own pending requests)
router.delete('/:id', authenticate, async (req: AuthRequest, res: Response) => {
  try {
    const requestId = parseInt(req.params.id);
    const userId = req.user!.id;
    const userRole = req.user!.role;

    const [requests] = await pool.execute(
      'SELECT * FROM help_requests WHERE id = ?',
      [requestId]
    ) as any[];

    if (requests.length === 0) {
      return res.status(404).json({ error: 'Request not found' });
    }

    const request = requests[0];

    // Only resident can delete their own pending requests, or admin can delete any
    if (userRole !== 'Admin' && (request.resident_id !== userId || request.status !== 'Pending')) {
      return res.status(403).json({ error: 'Access denied' });
    }

    await pool.execute('DELETE FROM help_requests WHERE id = ?', [requestId]);

    res.json({ message: 'Request deleted successfully' });
  } catch (error: any) {
    console.error('Delete request error:', error);
    res.status(500).json({ error: 'Internal server error', details: error.message });
  }
});

export default router;

