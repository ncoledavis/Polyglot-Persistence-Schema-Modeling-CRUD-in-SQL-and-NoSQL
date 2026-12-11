import { MongoClient } from 'mongodb';
import { config } from '../config.js';

// monitorCommands lets tests count the commands a request really sends to the server.
export const client = new MongoClient(config.mongoUrl, { monitorCommands: true });

let db;

export async function getProjectsCollection() {
  if (!db) {
    await client.connect();
    db = client.db(config.mongoDb);
    const existing = await db.listCollections({ name: 'projects' }).toArray();
    if (existing.length === 0) {
      await db.createCollection('projects', {
        validator: {
          $jsonSchema: {
            bsonType: 'object',
            required: ['_id', 'name', 'tasks', 'createdAt', 'updatedAt'],
            properties: {
              _id: { bsonType: 'string' },
              name: { bsonType: 'string', minLength: 1, maxLength: 200 },
              description: { bsonType: 'string' },
              tasks: {
                bsonType: 'array',
                items: {
                  bsonType: 'object',
                  required: ['_id', 'title', 'status'],
                  properties: {
                    _id: { bsonType: 'string' },
                    title: { bsonType: 'string', minLength: 1, maxLength: 200 },
                    status: { enum: ['todo', 'in_progress', 'done'] },
                  },
                },
              },
            },
          },
        },
      });
    }
  }
  return db.collection('projects');
}

export const closeMongo = () => client.close();
