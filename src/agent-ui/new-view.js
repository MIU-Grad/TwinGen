// New station: filled in by the Spec extraction step (Clarifier and Spec writer).
import { notice } from './dom.js';

export async function renderNew(root) {
  root.append(notice({ iconName: 'sparkles', title: 'New station', body: 'Spec extraction opens here.' }));
}
