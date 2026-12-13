/**
 * Item ID offset configuration for Chest UI.
 *
 * Chest UI renders icons by encoding a numeric texture ID into the form button:
 *   finalID = itemID * 65536 + aux
 * Custom items added by other packs are inserted into the texture atlas starting
 * at CUSTOM_ITEM_INSERT_THRESHOLD (Bedrock 1.26.x = 850). Every vanilla item with
 * ID >= 850 is shifted up by the number of custom items. Blocks use negative IDs
 * and are not shifted.
 *
 * The Script API cannot read the runtime numeric texture ID, so the custom-item
 * count can only be estimated. List known custom items in constants.js
 * (`custom_content`, type 'item'); for hidden/creative-locked items that cannot be
 * listed, an admin can override the count at runtime:
 *
 *   /scriptevent chestui:custom_item_offset <count>
 *   /scriptevent chestui:custom_item_offset 0     (or "auto") -> clear override
 *
 * This module registers that scriptevent itself when imported, so any pack using
 * forms.js gets the command without editing its entry file.
 */

import { world, system } from '@minecraft/server';

/** Bedrock 1.26.x inserts custom items at texture ID 850 (was 256). */
export const CUSTOM_ITEM_INSERT_THRESHOLD = 850;

/** Dynamic Property holding an optional admin override of the custom-item count. */
export const CUSTOM_OFFSET_DP = 'chestui:custom_item_offset';

/** Scriptevent id for the admin command. */
export const CUSTOM_OFFSET_EVENT = 'chestui:custom_item_offset';

/**
 * Read the admin override from the Dynamic Property.
 * Returns null when unset or invalid.
 * @returns {number|null}
 */
export function getManualOffsetOverride() {
	try {
		const raw = world.getDynamicProperty(CUSTOM_OFFSET_DP);
		if (typeof raw === 'number' && Number.isFinite(raw) && raw >= 0) return Math.floor(raw);
		if (typeof raw === 'string' && raw.trim() !== '') {
			const n = Number(raw);
			if (Number.isFinite(n) && n >= 0) return Math.floor(n);
		}
	} catch (_) { /* DP not ready */ }
	return null;
}

/**
 * Persist an admin override of the custom-item count.
 * @param {number} count
 * @returns {boolean}
 */
export function setManualOffsetOverride(count) {
	if (!Number.isFinite(count) || count < 0) return false;
	try {
		world.setDynamicProperty(CUSTOM_OFFSET_DP, Math.floor(count));
		return true;
	} catch (e) {
		console.warn(`[ChestUI] Failed to set custom-item offset: ${e}`);
		return false;
	}
}

/** Clear the override and return to auto-detection. */
export function clearManualOffsetOverride() {
	try {
		world.setDynamicProperty(CUSTOM_OFFSET_DP, undefined);
		return true;
	} catch (_) { return false; }
}

/**
 * Total offset to apply.
 * Priority: admin DP override > detected count from constants.js.
 * @param {number} [detectedCount] number_of_custom_items from constants.js
 * @returns {number}
 */
export function getTotalCustomItemOffset(detectedCount = 0) {
	const override = getManualOffsetOverride();
	if (override !== null) return override;
	return Math.max(0, Math.floor(detectedCount || 0));
}

/**
 * Apply the offset to a numeric texture ID.
 *   ID < 0                    -> unchanged (blocks, stable)
 *   0 <= ID < 850             -> unchanged (older vanilla items)
 *   ID >= 850                 -> + offset (region shifted by custom items)
 * @param {number|undefined} ID
 * @param {number} [detectedCount]
 * @returns {number|undefined}
 */
export function calculateSafeItemID(ID, detectedCount = 0) {
	if (ID === undefined || !Number.isFinite(ID)) return undefined;
	if (ID < CUSTOM_ITEM_INSERT_THRESHOLD) return ID;
	return ID + getTotalCustomItemOffset(detectedCount);
}

/**
 * Final encoded texture ID for a form button.
 * @param {number|undefined} ID
 * @param {number} [detectedCount]
 * @param {boolean} [enchanted]
 * @returns {number|undefined}
 */
export function calculateFinalTextureID(ID, detectedCount = 0, enchanted = false) {
	const safeID = calculateSafeItemID(ID, detectedCount);
	if (safeID === undefined) return undefined;
	return (safeID * 65536) + (enchanted ? 32768 : 0);
}

/** Log the current offset state (useful for debugging icon shifts). */
export function logOffsetState(detectedCount = 0) {
	const override = getManualOffsetOverride();
	const total = getTotalCustomItemOffset(detectedCount);
	console.log(`[ChestUI] custom-item offset = ${total} (source: ${override !== null ? 'admin-override' : 'detected'}, threshold: ${CUSTOM_ITEM_INSERT_THRESHOLD})`);
	return total;
}

// Self-register the admin command when this module is imported.
system.afterEvents.scriptEventReceive.subscribe(ev => {
	if (ev.id !== CUSTOM_OFFSET_EVENT) return;
	const raw = String(ev.message ?? '').trim();
	const reply = text => {
		const player = ev.sourceEntity;
		if (player && typeof player.sendMessage === 'function') player.sendMessage(text);
		else console.log(`[ChestUI] ${text.replace(/§./g, '')}`);
	};
	if (raw === '' || raw === '0' || raw.toLowerCase() === 'auto') {
		clearManualOffsetOverride();
		reply('§a[ChestUI] Custom-item offset reset to auto.');
		return;
	}
	if (!/^\d+$/.test(raw)) {
		reply('§c[ChestUI] Usage: /scriptevent chestui:custom_item_offset <count|0|auto>');
		return;
	}
	if (setManualOffsetOverride(Number(raw))) {
		reply(`§a[ChestUI] Custom-item offset = ${raw}. Item IDs >= 850 will be shifted by ${raw}.`);
	} else {
		reply('§c[ChestUI] Could not save the offset.');
	}
});
