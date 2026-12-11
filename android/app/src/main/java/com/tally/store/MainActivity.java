package com.tally.store;

import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    public void onCreate(Bundle savedInstanceState) {
        // The folder picker behind "Keep as file" when the phone blocks Documents.
        registerPlugin(FolderSavePlugin.class);
        super.onCreate(savedInstanceState);
    }
}
