package main

import (
	"encoding/json"
	"fmt"
	"log"
	"net/http"
	"strconv"
	"strings"
	"time"
)

type ItemStyle struct {
	creator                uint64 // Only for workshop items, 0 for game items
	id                     uint64
	style                  int
	modelPlayer            string
	modelPlayerPerClass    map[string]string
	modelPlayerPerClassBlu map[string]string
	modelPlayerPerClassRed map[string]string
}

func (item *ItemStyle) getModel(class string) (string, string) {
	var blu, red string

	// First, model player
	red = item.modelPlayer

	// Second, model per class
	if item.modelPlayerPerClass != nil {
		model := getModelPerClass(item.modelPlayerPerClass, class)
		if model != "" {
			red = model
		}
	}

	// Then, model per class / color (case for the grandmaster)
	if item.modelPlayerPerClassRed != nil {
		model := getModelPerClass(item.modelPlayerPerClassRed, class)
		if model != "" {
			red = model
		}
	}

	if item.modelPlayerPerClassBlu != nil {
		model := getModelPerClass(item.modelPlayerPerClassBlu, class)
		if model != "" {
			blu = model
		}
	}

	if red == blu {
		blu = ""
	}

	return red, blu
}

func getModelPerClass(perClass map[string]string, class string) string {
	convertDemo := func(class string) string {
		if class == "demoman" {
			return "demo"
		} else {
			return class
		}
	}

	model, found := perClass[class]
	if found {
		return model
	}

	model, found = perClass["basename"]
	if found {
		return strings.ReplaceAll(model, "%s", convertDemo(class))
	}

	return ""
}

var itemsReady = false
var gameList = [2]map[uint64]map[int]ItemStyle{{}, {}}

type ItemSource int

const (
	SourceGame ItemSource = 0
	SourceWorkshop
)

func initItems() error {
	var resp *http.Response
	req, err := http.NewRequest("GET", ItemsUrl, nil)
	if err != nil {
		return fmt.Errorf("failed to create request")
	}

	for {
		resp, err = http.DefaultClient.Do(req)
		if err == nil && resp.StatusCode >= 200 && resp.StatusCode < 300 {
			break
		}
		time.Sleep(time.Minute)
	}
	defer resp.Body.Close()

	result := map[string]any{}
	err = json.NewDecoder(resp.Body).Decode(&result)
	if err != nil {
		return fmt.Errorf("failed to decode json %w", err)
	}

	initItems2(result)

	itemsReady = true

	return nil
}

func initItems2(itemsJson map[string]any) error {
	var items map[string]any
	var ok bool
	if items, ok = itemsJson["items"].(map[string]any); !ok {
		return fmt.Errorf("failed to get items key")
	}

	var defindexS string
	var defindex uint64
	var styleS string
	var style int
	var err error
	var item map[string]any
	for key, itemJson := range items {
		if item, ok = itemJson.(map[string]any); !ok {
			return fmt.Errorf("failed to get item defindex")
		}

		if defindexS, ok = item["defindex"].(string); !ok {
			return fmt.Errorf("failed to get item defindex")
		}
		defindex, err = strconv.ParseUint(defindexS, 10, 64)
		if err != nil {
			continue
		}

		if styleS, ok = item["style"].(string); !ok {
			return fmt.Errorf("failed to get item style")
		}
		style, err = strconv.Atoi(styleS)
		if err != nil {
			continue
		}

		log.Println(key, defindex, style)
		addItem(SourceGame, 0, defindex, style, item)
	}
	return nil
}

func addItem(source ItemSource, creator uint64, id uint64, style int, itemJson map[string]any) *ItemStyle {
	getMap := func(data map[string]any, key string) map[string]string {
		if modelPlayerPerClass, ok := data["model_player_per_class"].(map[string]any); ok {
			m := map[string]string{}

			for key, value := range modelPlayerPerClass {
				if s, ok := value.(string); ok {
					m[key] = s
				}
			}
			return m
		}
		return nil
	}

	item := ItemStyle{creator: creator, id: id, style: style}
	if modelPlayer, ok := itemJson["model_player"].(string); ok {
		item.modelPlayer = modelPlayer
	}

	item.modelPlayerPerClass = getMap(itemJson, "model_player_per_class")
	item.modelPlayerPerClassRed = getMap(itemJson, "modelPlayerPerClassRed")
	item.modelPlayerPerClassBlu = getMap(itemJson, "modelPlayerPerClassBlu")

	styles, found := gameList[source][id]
	if !found {
		styles = map[int]ItemStyle{}
		gameList[source][id] = styles
	}

	styles[style] = item

	return &item
}

func getItem(source ItemSource, id uint64, style int) *ItemStyle {
	item, found := gameList[source][id][style]
	if found {
		return &item
	}

	return nil
}

func getModels(source ItemSource, id uint64, style int, class string) (string, string, error) {
	if !itemsReady {
		return "", "", fmt.Errorf("items are not ready, try again later")
	}

	item, found := gameList[source][id][style]
	if found {
		red, blu := item.getModel(class)
		return red, blu, nil
	}
	log.Println(item, found)

	return "", "", nil
}
