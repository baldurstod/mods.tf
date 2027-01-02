import { CanvasAttributes, CanvasLayout, CanvasView, Graphics } from 'harmony-3d';
import { cleanFileName, Page, saveFile, ShortcutHandler } from 'harmony-browser-utils';
import { Tf2ItemId } from 'harmony-tf2-utils';
import { JSONObject } from 'harmony-types';
import { CompoundInputElement, createElement, createShadowRoot, createTextInput, hide, I18n, show } from 'harmony-ui';
import { base64ToArrayBuffer, fetchApi, Map3 } from 'harmony-utils';
import { ItemFilterAttribute, STEAM_WORKSHOP_URL, Tf2CharacterManager, Tf2CharactersList, Tf2CharacterToClass, Tf2Class, Tf2Classes, Tf2ItemFilter, Tf2ItemManager, Tf2ItemSource, Tf2ItemTemplate, Tf2LoadoutController } from 'loadout';
import mainCSS from '../../css/main.css';
import { inventoryPath, LOADOUT_LAYOUT, MAIN_CANVAS } from '../constants';
import { Controller } from '../controller';
import { loadoutScene } from '../loadout/scene';

export type MainPageActivationParameters = {
	itemId?: number;
	itemStyle?: number;
}

export class MainPage extends Page<MainPageActivationParameters> {
	#shadowRoot?: ShadowRoot;
	#htmlItemsContainer?: HTMLElement;
	#htmlSingleItem?: HTMLElement;
	#htmlSingleItemImg?: HTMLImageElement;
	#htmlSingleItemName?: HTMLElement;
	#htmlItemClasses = new Map<Tf2Classes, [HTMLLabelElement, HTMLInputElement]>();
	#htmlItemList?: HTMLElement;
	#htmlItemReplacementList?: HTMLElement;
	#htmlSelectAtLeastOne?: HTMLElement;
	#htmlNameFilter?: HTMLInputElement;
	#mainCanvas: CanvasAttributes | null = null;
	#htmlCanvas!: HTMLCanvasElement;
	#itemsInitialized = false;
	#htmlItems = new Map3<Tf2ItemSource, Tf2ItemId, number, HTMLElement>();
	#htmlItemsReplacement = new Map3<Tf2ItemSource, Tf2ItemId, number, HTMLElement>();
	#imgIntersectionObserver: IntersectionObserver;
	#images = new Map<HTMLImageElement, string>();
	readonly #replacementFilter = new Tf2ItemFilter();
	#selectedWorkshopItemId?: number;
	#selectedWorkshopItemStyle?: number;

	constructor() {
		super('');
		Tf2LoadoutController.addEventListener('itemsloaded', () => this.#refreshItems());
		Tf2LoadoutController.addEventListener('filtersupdated', () => this.#refreshItems());
		this.#replacementFilter.displayCosmetics = true;

		const callback: IntersectionObserverCallback = (entries, observer) => {
			entries.forEach(entry => {
				if (entry.isIntersecting) {
					const img = (entry.target as HTMLImageElement);
					const src = this.#images.get(img);
					if (src) {
						img.src = src;
						observer.unobserve(img);
					}
				}
			});
		};
		this.#imgIntersectionObserver = new IntersectionObserver(callback);
	}

	override async activated(params?: MainPageActivationParameters): Promise<void> {
		console.info('main page activated ', params);
		Controller.dispatchEvent('pageactivated', { detail: 'main' });
		this.#initItems();
		this.#htmlNameFilter?.focus();

		if (params?.itemId !== undefined) {
			this.displaySingleItem(params.itemId, params.itemStyle ?? 0);
		} else {
			this.displayAllItems();
		}
	}

	override async deactivated(): Promise<void> {

	}

	displaySingleItem(itemId: number, itemStyle: number): void {
		this.#selectedWorkshopItemId = itemId;
		this.#selectedWorkshopItemStyle = itemStyle;
		this.#initHTML();
		hide(this.#htmlItemsContainer);
		show(this.#htmlSingleItem);

		const template = Tf2ItemManager.getItemTemplate('tf2workshop', itemId, itemStyle);

		const used = template?.getUsedByClasses();

		console.info('template', template, template?.getUsedByClasses());

		this.#htmlSingleItemImg!.src = template?.imageInventory ?? '';
		this.#htmlSingleItemName!.innerText = template?.name ?? '';

		for (const [c, [label, checkox]] of this.#htmlItemClasses) {
			if (used?.has(c)) {
				show(label);
				checkox.checked = true;
			} else {
				hide(label);
				checkox.checked = false;
			}
		}

		void this.#updateClassFilter();
	}

	async #updateClassFilter(): Promise<void> {
		//const filter = new Tf2ItemFilter();
		this.#replacementFilter.displayCosmetics = true;
		//filter.classes = s;
		//const s = new Set<Tf2Classes>();
		hide(this.#htmlSelectAtLeastOne);

		let count = 0;
		this.#replacementFilter.classes.clear();
		for (const [c, [label, checkox]] of this.#htmlItemClasses) {
			if (checkox.checked) {
				this.#replacementFilter.classes.add(c);
				++count;
			}
		}

		this.#replacementFilter.rejectAll = false;
		if (count === 0) {
			this.#replacementFilter.rejectAll = true;
			show(this.#htmlSelectAtLeastOne);
		}

		//Tf2LoadoutController.dispatchEvent('setitemfilter', { detail: { attribute: ItemFilterAttribute.Classes, value: s } });
		console.info('setitemfilter', this.#replacementFilter.classes);

		await Tf2ItemManager.initItems();
		//const [items, conflictingItems, excludedItems] = Tf2ItemManager.getFilteredItems(filter);
		//console.info('filtered items', items, conflictingItems, excludedItems);
		this.#refreshItemsReplacement();
	}

	displayAllItems(): void {
		this.#initHTML();
		show(this.#htmlItemsContainer);
		hide(this.#htmlSingleItem);
		Tf2LoadoutController.dispatchEvent('setitemfilter', { detail: { attribute: ItemFilterAttribute.Id, value: undefined } });
		//this.#refreshItems();
	}

	#initHTML(): HTMLElement {
		if (this.#shadowRoot) {
			return this.#shadowRoot.host as HTMLElement;
		}

		this.#mainCanvas = Graphics.addCanvas({
			name: MAIN_CANVAS,
			layouts: [
				new CanvasLayout(LOADOUT_LAYOUT,
					[
						new CanvasView({
							name: 'main',
							scene: loadoutScene,
						}),
					],
				),
			],
			autoResize: true,
			useLayout: LOADOUT_LAYOUT,
		});

		if (this.#mainCanvas) {
			this.#htmlCanvas = this.#mainCanvas.canvas;
			ShortcutHandler.addContext('3dview', this.#htmlCanvas);
		} else {
			// TODO: display error
		}

		let nameFilter: CompoundInputElement;
		let characters: HTMLElement;
		let classes: HTMLElement;
		this.#shadowRoot = createShadowRoot('div', {
			adoptStyle: mainCSS,
			childs: [
				this.#htmlItemsContainer = createElement('div', {
					class: 'items-container',
					childs: [
						createElement('div', {
							class: 'filters',
							childs: [
								nameFilter = createTextInput({
									class: 'name',
									label: '#name',
									$input: (event: InputEvent) => {
										Tf2LoadoutController.dispatchEvent('setitemfilter', { detail: { attribute: ItemFilterAttribute.Name, value: (event.target as HTMLInputElement).value } });
										this.#refreshItems();
									},
								}),
								createElement('div', { class: 'class-filter' }),
							],
						}),
						this.#htmlItemList = createElement('div', {
							class: 'items',
							child: createElement('div', { class: 'spacer' }),
						}),
					],
				}),
				this.#htmlSingleItem = createElement('div', {
					class: 'single-item',
					hidden: true,
					childs: [
						createElement('button', {
							i18n: '#back_to_item_list',
							$click: () => this.displayAllItems(),
						}),
						createElement('div', {
							class: 'mod-item',
							childs: [
								createElement('div', {
									class: 'mod-item-header',
									childs: [
										this.#htmlSingleItemImg = createElement('img', {
											class: 'mod-item-img',
										}),
										this.#htmlSingleItemName = createElement('span', {
											class: 'mod-item-name',
										}),
									],
								}),
								createElement('span', {
									i18n: '#select_the_classes_affect_item_selection',
								}),
								this.#htmlSelectAtLeastOne = createElement('span', {
									i18n: '#select_at_least_one_class',
									hidden: true,
								}),
								classes = createElement('div', {
									class: 'mod-item-classes',
									childs: [
									],
								}),
								createElement('span', {
									i18n: '#select_a_replacement_item',
								}),
								/*
								createElement('div', {
									class: 'mod-item-item-list',
									childs: [
										createElement('div', {
											style: 'position:absolute;top:500px;background-color: blue;height: 20px;  width: 100%;',
										}),
									],
								}),
								*/
								this.#htmlItemReplacementList = createElement('div', {
									class: 'items',
									child: createElement('div', { class: 'spacer' }),
								}),
							],
						}),
					]
				}),
				createElement('div', {
					class: 'viewer',
					childs: [
						this.#htmlCanvas,
						characters = createElement('div', { class: 'characters' }),
					],
				}),
			],
		});

		for (const c in Tf2CharacterToClass) {
			let htmlInput: HTMLInputElement;
			let htmlLabel = createElement('label', {
				parent: classes,
				childs: [
					htmlInput = createElement('input', {
						type: 'checkbox',
						$input: () => this.#updateClassFilter(),
					}),
					createElement('span', {
						innerText: c,
					}),
				],
			});

			this.#htmlItemClasses.set(c as Tf2Classes, [htmlLabel, htmlInput]);
		}

		this.#htmlNameFilter = nameFilter.input;
		I18n.observeElement(this.#shadowRoot);

		this.#htmlItemList.addEventListener('scroll', () => this.#handleItemsScroll(), { passive: true });
		this.#htmlItemReplacementList.addEventListener('scroll', () => this.#handleItemsReplacementScroll(), { passive: true });
		// Refresh item in case the window is resized
		new ResizeObserver(() => this.#refreshItems()).observe(this.#htmlItemList);
		new ResizeObserver(() => this.#refreshItemsReplacement()).observe(this.#htmlItemReplacementList);

		Tf2LoadoutController.dispatchEvent('setitemsortdirection', { detail: { source: 'tf2workshop', direction: 'descending' } });

		for (const [tf2Class, character] of Tf2CharactersList) {
			if (tf2Class >= 100 && tf2Class != Tf2Class.None) {
				continue;
			}

			const iconName = character.name.toLowerCase();
			createElement('img', {
				parent: characters,
				style: `order: var(--tf2-class-order-${iconName}, unset)`,
				class: `character-icon${character.hidden ? ' hidden' : ''}`,
				src: character.icon,
				$click: () => {
					Tf2CharacterManager.selectCharacter(tf2Class, loadoutScene, 0)
				},
			});
		}

		return this.#shadowRoot?.host as HTMLElement;
	}

	get htmlElement() {
		return this.#shadowRoot?.host as (HTMLElement | undefined) ?? this.#initHTML();
	}

	async #initItems(): Promise<void> {
		if (this.#itemsInitialized) {
			return;
		}
		Tf2LoadoutController.dispatchEvent('setitemfilter', { detail: { attribute: ItemFilterAttribute.Workshop, value: true } })
		Tf2LoadoutController.dispatchEvent('setitemfilter', { detail: { attribute: ItemFilterAttribute.DisplayCosmetics, value: true } })
		await Tf2ItemManager.initWorkshopItems();
		this.#itemsInitialized = true;
	}

	#refreshItems(): void {
		for (const [, , , htmlItem] of this.#htmlItems) {
			hide(htmlItem);
		}

		const selectedItems = Tf2ItemManager.getSelectedItems();
		const [items, conflictingItems, excludedItems] = Tf2ItemManager.getFilteredItems();

		const w = this.#htmlItemList!.clientWidth;
		const elementSize = 200;//OptionsManager.getItem('app.css.variables.item-manager-item-size') as number ?? 150;
		const columns = w / elementSize;
		const offset = (columns % 1) * elementSize / 2;
		this.#htmlItemList!.style.setProperty('--item-size', `${elementSize}px`);
		this.#htmlItemList!.style.setProperty('--offset', `${offset}px`);

		let row = 0;
		let column = 0;
		for (const [source, id, style, item] of items) {
			let htmlItem = this.#htmlItems.get(source, id, style);
			if (htmlItem) {
				//this.#htmlItemsContainer?.append(htmlItem);
				show(htmlItem);
			} else {
				let img: HTMLImageElement;
				htmlItem = createElement('div', {
					class: 'item',
					childs: [
						img = createElement('img', {
							$click: () => this.#itemClicked(item),
						}),
						createElement('div', {
							class: 'links',
							childs: [
								createElement('a', {
									href: `${STEAM_WORKSHOP_URL}${item.id}`,
									target: '_blank',
									innerText: item.name,
									title: item.name,
								}),
								/*
								createElement('a', {
									href: `${STEAM_PROFILE_URL}${item.getDefinition().creator}`,
									target: '_blank',
									innerText: item.name,
									title: item.name,
								}),
								*/
							],
						}),
					],
				});

				this.#imgIntersectionObserver.observe(img);
				this.#images.set(img, item.imageInventory ?? '');

				this.#htmlItems.set(source, id, style, htmlItem);
			}
			htmlItem?.classList.remove('conflicting');

			htmlItem.style.position = 'absolute';
			htmlItem.style.setProperty('--row', String(row));
			htmlItem.style.setProperty('--column', String(column));
			const top = String(row * elementSize);
			const left = String(column * elementSize + offset);
			htmlItem.setAttribute('top', top);
			htmlItem.setAttribute('left', left);

			if (selectedItems.has(source, id, style)) {
				htmlItem?.classList.add('item-selected');
			} else {
				htmlItem?.classList.remove('item-selected');
				if (conflictingItems.has(source, id, style)) {
					htmlItem?.classList.add('conflicting');
				}
			}

			++column;
			if (column + 1 > columns) {
				// Wrap to the next row
				column = 0;
				++row;
			}
		}

		this.#htmlItemList!.style.setProperty('--rows', String(row));

		this.#handleItemsScroll();
	}

	#refreshItemsReplacement(): void {
		for (const [, , , htmlItem] of this.#htmlItemsReplacement) {
			hide(htmlItem);
		}

		//const selectedItems = Tf2ItemManager.getSelectedItems();
		const [items/*, conflictingItems, excludedItems*/] = Tf2ItemManager.getFilteredItems(this.#replacementFilter);
		console.info(items.size, items);

		const w = this.#htmlItemReplacementList!.clientWidth;
		const elementSize = 200;//OptionsManager.getItem('app.css.variables.item-manager-item-size') as number ?? 150;
		const columns = w / elementSize;
		const offset = (columns % 1) * elementSize / 2;
		this.#htmlItemReplacementList!.style.setProperty('--item-size', `${elementSize}px`);
		this.#htmlItemReplacementList!.style.setProperty('--offset', `${offset}px`);

		let row = 0;
		let column = 0;
		for (const [source, id, style, item] of items) {
			let htmlItem = this.#htmlItemsReplacement.get(source, id, style);
			if (htmlItem) {
				//this.#htmlItemsContainer?.append(htmlItem);
				show(htmlItem);
			} else {
				let img: HTMLImageElement;
				htmlItem = createElement('div', {
					class: 'item',
					childs: [
						img = createElement('img', {
							$click: () => this.#itemReplacementClicked(item),
						}),
						createElement('div', {
							class: 'item-name',
							innerText: item.name,
						}),
					],
				});

				const imageInventory = item.imageInventory;
				let src = '';
				if (imageInventory) {
					if (imageInventory && imageInventory.startsWith('http')) {
						src = imageInventory;
					} else {
						src = inventoryPath + imageInventory.toLowerCase() + '.png';
					}
				}

				this.#imgIntersectionObserver.observe(img);
				this.#images.set(img, src);

				this.#htmlItemsReplacement.set(source, id, style, htmlItem);
			}
			htmlItem?.classList.remove('conflicting');

			htmlItem.style.position = 'absolute';
			htmlItem.style.setProperty('--row', String(row));
			htmlItem.style.setProperty('--column', String(column));
			const top = String(row * elementSize);
			const left = String(column * elementSize + offset);
			htmlItem.setAttribute('top', top);
			htmlItem.setAttribute('left', left);

			++column;
			if (column + 1 > columns) {
				// Wrap to the next row
				column = 0;
				++row;
			}
		}

		this.#htmlItemReplacementList!.style.setProperty('--rows', String(row));

		this.#handleItemsReplacementScroll();
	}

	#handleItemsScroll(): void {
		const scrollTop = this.#htmlItemList!.scrollTop;

		for (const [, , , item] of this.#htmlItems) {
			const itemTop = Number(item.getAttribute('top'));
			if (itemTop + 200 > scrollTop && itemTop < scrollTop + this.#htmlItemList!.clientHeight) {
				this.#htmlItemList!.append(item);
			} else {
				item.remove();
			}
		}
	}

	#handleItemsReplacementScroll(): void {
		const scrollTop = this.#htmlItemReplacementList!.scrollTop;

		for (const [, , , item] of this.#htmlItemsReplacement) {
			const itemTop = Number(item.getAttribute('top'));
			if (itemTop + 200 > scrollTop && itemTop < scrollTop + this.#htmlItemReplacementList!.clientHeight) {
				this.#htmlItemReplacementList!.append(item);
			} else {
				item.remove();
			}
		}
	}

	async #itemClicked(item: Tf2ItemTemplate): Promise<void> {
		// Pick the first class
		const currentCharacter = Tf2CharacterManager.getCurrentCharacter();

		let tf2Class: Tf2Class | undefined = undefined;
		if (currentCharacter) {
			const c = Tf2CharactersList.get(currentCharacter.characterClass);
			if (c && item.getUsedByClasses().has(c.npc)) {
				tf2Class = currentCharacter.characterClass;
			}
		}

		if (tf2Class === undefined) {
			const usedBy = item.getUsedByClasses().entries().next().value;
			if (!usedBy) {
				console.warn('can\'t find used by', item);
				return;
			}

			tf2Class = Tf2CharacterToClass[usedBy[0] as Tf2Classes];
			if (tf2Class === undefined) {
				console.warn('can\'t find class', item);
				return;
			}
		}

		const character = await Tf2CharacterManager.selectCharacter(tf2Class, loadoutScene, 0);
		await character.toggleItem(item);
	}

	async #itemReplacementClicked(item: Tf2ItemTemplate): Promise<void> {
		if (this.#selectedWorkshopItemId === undefined || this.#selectedWorkshopItemStyle === undefined) {
			return;
		}

		const workshopTemplate = Tf2ItemManager.getItemTemplate('tf2workshop', this.#selectedWorkshopItemId, this.#selectedWorkshopItemStyle);
		if (!workshopTemplate) {
			// TODO: display an error message
			return;
		}

		console.info(item.name, this.#replacementFilter.classes, item);

		const selectedClasses: Tf2Classes[] = [];
		for (const [c, [label, checkox]] of this.#htmlItemClasses) {
			if (checkox.checked) {
				selectedClasses.push(c);
			}
		}

		console.info(selectedClasses);

		const { response } = await fetchApi<JSONObject>(document.location.origin, 'get-vpk', 1, {
			workshop_id: this.#selectedWorkshopItemId,
			workshop_style: this.#selectedWorkshopItemStyle,
			replacement_id: item.id,
			replacement_style: item.style,
			classes: selectedClasses
		});

		console.info(response);


		if (!response.success) {
			// TODO: display error message
			return
		}



		const content = base64ToArrayBuffer(response.result!.vpk as string);

		const filename = cleanFileName(`mods.tf ${item.name} ${workshopTemplate.name} ${workshopTemplate.id}.vpk`);

		const file = new File([new Blob([content])], filename);

		saveFile(file);


		/*
		if (response.success) {
			this.#items = (response.result!.items as JSONObject[] | undefined) ?? [];
			this.#uploadedItems = (response.result!.uploaded as JSONObject[] | undefined) ?? [];
			return true;
		} else {
			this.#items = [];
			this.#uploadedItems = [];
			return false;
		}
		*/
	}

	async selectItem(id: number, style: number): Promise<void> {
		Tf2LoadoutController.dispatchEvent('setitemfilter', { detail: { attribute: ItemFilterAttribute.Id, value: id } });
		await this.#initItems();

		const template = Tf2ItemManager.getItemTemplate('tf2workshop', id, style);
		if (template) {
			await this.#itemClicked(template);
		}
	}
}
