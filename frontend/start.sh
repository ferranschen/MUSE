#!/bin/bash

# Frontend start script for Multi-Agent Data System

echo "Starting Multi-Agent Data Frontend..."
echo "====================================="

# Check if Node.js is installed
if ! command -v node &> /dev/null
then
    echo "Error: Node.js is not installed"
    echo "Please install Node.js from https://nodejs.org/"
    exit 1
fi

# Check if npm is installed
if ! command -v npm &> /dev/null
then
    echo "Error: npm is not installed"
    exit 1
fi

echo "Node version: $(node --version)"
echo "npm version: $(npm --version)"

# Check if node_modules exists
if [ ! -d "node_modules" ]; then
    echo ""
    echo "Installing dependencies..."
    npm install
fi

echo ""
echo "Starting Vite development server..."
echo "Frontend will be available at http://localhost:3000"
echo ""
echo "Press CTRL+C to stop the server"
echo "====================================="
echo ""

# Start the development server
npm run dev
