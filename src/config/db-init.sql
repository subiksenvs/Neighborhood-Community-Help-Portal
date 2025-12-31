-- Create database if not exists
CREATE DATABASE IF NOT EXISTS neighbourhood_help;
USE neighbourhood_help;

-- Users Table
CREATE TABLE IF NOT EXISTS users (
  id INT AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(255) NOT NULL,
  contact_info VARCHAR(255) NOT NULL,
  location VARCHAR(255) NOT NULL,
  role ENUM('Resident', 'Helper', 'Admin') NOT NULL DEFAULT 'Resident',
  password VARCHAR(255) NOT NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP
);

-- HelpRequests Table
CREATE TABLE IF NOT EXISTS help_requests (
  id INT AUTO_INCREMENT PRIMARY KEY,
  resident_id INT NOT NULL,
  helper_id INT NULL,
  title VARCHAR(255) NOT NULL,
  description TEXT NOT NULL,
  category VARCHAR(100) NOT NULL,
  status ENUM('Pending', 'Accepted', 'In-progress', 'Completed') NOT NULL DEFAULT 'Pending',
  attachments VARCHAR(500) NULL,
  created_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP,
  updated_at TIMESTAMP DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP,
  FOREIGN KEY (resident_id) REFERENCES users(id) ON DELETE CASCADE,
  FOREIGN KEY (helper_id) REFERENCES users(id) ON DELETE SET NULL
);

-- Create indexes for better performance
CREATE INDEX idx_resident_id ON help_requests(resident_id);
CREATE INDEX idx_helper_id ON help_requests(helper_id);
CREATE INDEX idx_status ON help_requests(status);
CREATE INDEX idx_category ON help_requests(category);

