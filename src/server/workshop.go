package main

import (
	"bytes"
	"encoding/json"
	"fmt"
	"io"
	"net/http"
	"strconv"
	"sync"
)

var workshopItemToCreator = map[int64]int64{}

var mu sync.Mutex

func initWorkshopItems() error {
	mu.Lock()
	defer mu.Unlock()

	var jsonStr = []byte(`{"action":"get-items","version":1,"params":{}}`)
	req, err := http.NewRequest("POST", WorkshopApiUrl, bytes.NewBuffer(jsonStr))
	if err != nil {
		return fmt.Errorf("failed to create request")
	}

	req.Header.Set("Content-Type", "application/json")

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return fmt.Errorf("failed to execute request")
	}
	defer resp.Body.Close()

	responseBody := map[string]any{}
	err = json.NewDecoder(resp.Body).Decode(&responseBody)
	if err != nil {
		return fmt.Errorf("failed to decode json %w", err)
	}

	if success, ok := responseBody["success"].(bool); !ok || !success {
		return fmt.Errorf("failed to get workshop items")
	}

	var result map[string]any
	var ok bool
	if result, ok = responseBody["result"].(map[string]any); !ok {
		return fmt.Errorf("failed to cast workshop items result")
	}

	initWorkshopItems2(result)

	itemsReady = true

	return nil
}

func initWorkshopItems2(itemsJson map[string]any) error {
	var items []any
	var ok bool
	if items, ok = itemsJson["items"].([]any); !ok {
		return fmt.Errorf("failed to get items key")
	}

	var publishedfileidS string
	var publishedfileid int64
	var creatorS string
	var creator int64
	var err error
	var item map[string]any
	for _, itemJson := range items {
		if item, ok = itemJson.(map[string]any); !ok {
			return fmt.Errorf("failed to get item defindex")
		}

		if publishedfileidS, ok = item["publishedfileid"].(string); !ok {
			return fmt.Errorf("failed to get item publishedfileid")
		}
		publishedfileid, err = strconv.ParseInt(publishedfileidS, 10, 64)
		if err != nil {
			continue
		}

		if creatorS, ok = item["creator"].(string); !ok {
			return fmt.Errorf("failed to get item style")
		}
		creator, err = strconv.ParseInt(creatorS, 10, 64)
		if err != nil {
			continue
		}

		workshopItemToCreator[publishedfileid] = creator
	}
	return nil
}

func getWorkshopCreator(id int64) (int64, error) {
	creator, found := workshopItemToCreator[id]
	if found {
		return creator, nil
	}

	err := initWorkshopItems()
	if err == nil {
		creator, found := workshopItemToCreator[id]
		if found {
			return creator, nil
		}
	}

	return 0, fmt.Errorf("creator not found")
}

func getWorkshopItemMetadatas(id int64, style int) (*ItemStyle, error) {
	item := getItem(SourceWorkshop, id, style)
	if item != nil {
		return item, nil
	}

	creator, err := getWorkshopCreator(id)
	if err != nil {
		return nil, nil
	}

	req, err := http.NewRequest("GET", fmt.Sprintf("%s%d/%d/%d/%d.json", WorkshopUgcUrl, creator, id, style, id), nil)
	if err != nil {
		return nil, fmt.Errorf("failed to create request")
	}

	resp, err := http.DefaultClient.Do(req)
	if err != nil {
		return nil, fmt.Errorf("failed to fetch workshop item metadatas")
	}
	defer resp.Body.Close()

	responseBody := map[string]any{}
	err = json.NewDecoder(resp.Body).Decode(&responseBody)
	if err != nil {
		return nil, fmt.Errorf("failed to decode json %w", err)
	}

	if result, ok := responseBody["result"].(float64); !ok || result != 1 {
		return nil, fmt.Errorf("failed to get workshop items")
	}

	if item, ok := responseBody["item"].(map[string]any); ok {
		i := addItem(SourceWorkshop, creator, id, style, item)
		return i, nil
	}

	return nil, fmt.Errorf("workshop item not found")
}

func getModel(creator int64, id int64, style int, path string) ([]byte, error) {
	resp, err := http.Get(fmt.Sprintf("%s%d/%d/%d/game/%s", WorkshopUgcUrl, creator, id, style, path))
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()

	data, err := io.ReadAll(resp.Body)
	if err != nil {
		return nil, err
	}
	resp.Body.Close()
	return data, nil
}
